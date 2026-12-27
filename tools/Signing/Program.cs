using System.IO.Compression;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Cryptography.Xml;
using System.Text.Json;
using System.Xml;
using System.Xml.Linq;
using TizenSdb.SigningManager;

// Only this process receives release secrets. Its output directory is restricted to
// the allowlisted web build, encrypted widgets and signed metadata. Do not log exceptions with certificate details.
const string appId = "BPearlTV01.BlackPearl";
const int limit = 32 * 1024 * 1024;
var stage = "input validation";
var temp = Directory.CreateTempSubdirectory("tv-signing-");
try
{
    bool portable = args is ["--portable", _, _];
    if (portable) args = args[1..];
    if (args is not [var input, var output] || Directory.Exists(output) || new FileInfo(input).Length > limit)
        throw new InvalidDataException();
    var widget = Path.Combine(temp.FullName, "BlackPearl.wgt");
    File.Copy(input, widget);
    string version;
    using (var zip = ZipFile.OpenRead(widget))
    {
        if (zip.Entries.Any(e => e.FullName != e.Name || e.Name is "author-signature.xml" or "signature1.xml") ||
            zip.Entries.Sum(e => e.Length) > limit ||
            zip.Entries.Select(e => e.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count() != zip.Entries.Count)
            throw new InvalidDataException();
        if (portable)
        {
            // Only the files produced by this app can go into a public release.
            string[] files = ["NOTICE.txt", "OFL.txt", "SourceSerif4.ttf", "config.xml", "icon.png", "index.html", "tv.css", "tv.js"];
            if (!zip.Entries.Select(e => e.FullName).Order(StringComparer.Ordinal).SequenceEqual(files)
                || zip.Entries.Any(e => e.Length == 0) || zip.GetEntry("config.xml")!.Length > 65536)
                throw new InvalidDataException();
        }
        using var config = zip.GetEntry("config.xml")!.Open();
        var root = XElement.Load(config);
        var app = root.Elements(XName.Get("application", "http://tizen.org/ns/widgets")).Single();
        version = (string)root.Attribute("version")!;
        if (Version.Parse(version).ToString(3) != version || (string?)app.Attribute("id") != appId ||
            (string?)app.Attribute("package") != "BPearlTV01" ||
            Path.GetFileName(input) != $"BlackPearlTizen-{version}-unsigned.zip")
            throw new InvalidDataException();
    }

    stage = "release keys";
    using var release = RSA.Create();
    release.ImportFromPem(System.Text.Encoding.UTF8.GetString(Secret("TV_RELEASE_PEM")));
    if (release.KeySize < 2048) throw new InvalidDataException();
    if (portable)
    {
        // The publisher attests to this exact archive. The home PC applies both Samsung signatures.
        var name = $"BlackPearl-{version}-portable.zip";
        var archive = File.ReadAllBytes(widget);
        var data = JsonSerializer.SerializeToUtf8Bytes(new
        {
            appId, channel = "portable", version, minHost = "0.3.198", package = name, encrypted = false,
            expires = DateTime.UtcNow.AddDays(365), sha256 = Convert.ToHexString(SHA256.HashData(archive))
        });
        var proof = release.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        Directory.CreateDirectory(output);
        File.WriteAllBytes(Path.Combine(output, name), archive);
        File.WriteAllBytes(Path.Combine(output, "portable.json"), JsonSerializer.SerializeToUtf8Bytes(new { payload = data, signature = proof }));
        Console.WriteLine($"Published signing metadata for TV version {version}.");
        return 0;
    }

    var readKey = Secret("TV_FEED_KEY");
    if (readKey.Length != 32) throw new InvalidDataException();

    // Samsung profiles can have different passwords. Rewrap only inside the private
    // runner temp directory to satisfy the signing library's single-password API.
    var ephemeral = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    stage = "author profile";
    var author = Profile("TV_AUTHOR", ephemeral, temp.FullName);
    stage = "distributor profile";
    var distributor = Profile("TV_DISTRIBUTOR", ephemeral, temp.FullName);
    if (author.Id == distributor.Id) throw new InvalidDataException();
    stage = "widget signing";
    await TizenWgtSigner.ReSignWgtWithCertsInPlace(widget, author.Path, distributor.Path, ephemeral);
    stage = "widget verification";
    using (var zip = ZipFile.OpenRead(widget))
    {
        VerifySignature(zip, "author-signature.xml", author.Id);
        VerifySignature(zip, "signature1.xml", distributor.Id);
    }

    stage = "feed encryption and signing";
    var bytes = File.ReadAllBytes(widget);
    if (bytes.Length > limit) throw new InvalidDataException();
    var encrypted = new byte[bytes.Length + 28];
    RandomNumberGenerator.Fill(encrypted.AsSpan(0, 12));
    using (var aes = new AesGcm(readKey, 16))
        aes.Encrypt(encrypted.AsSpan(0, 12), bytes, encrypted.AsSpan(28), encrypted.AsSpan(12, 16));
    var package = $"BlackPearl-{version}.wgt.enc";
    var payload = JsonSerializer.SerializeToUtf8Bytes(new
    {
        appId, channel = "private", version, minHost = "0.3.197", package, encrypted = true,
        expires = new[] { DateTime.UtcNow.AddDays(365), author.Until, distributor.Until }.Min(),
        sha256 = Convert.ToHexString(SHA256.HashData(bytes)),
        encryptedSha256 = Convert.ToHexString(SHA256.HashData(encrypted))
    });
    var signature = release.SignData(payload, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
    var envelope = JsonSerializer.SerializeToUtf8Bytes(new { payload, signature });
    Directory.CreateDirectory(output);
    File.WriteAllBytes(Path.Combine(output, package), encrypted);
    File.WriteAllBytes(Path.Combine(output, "manifest.json"), envelope);
    Console.WriteLine($"Signed and encrypted TV version {version}.");
    return 0;
}
catch
{
    Console.Error.WriteLine($"Private TV release stopped during {stage}. Check the inputs and certificate validity.");
    return 1;
}
finally { temp.Delete(true); }

static byte[] Secret(string name) =>
    Convert.FromBase64String(Environment.GetEnvironmentVariable(name) ?? throw new InvalidDataException());

static (string Path, string Id, DateTime Until) Profile(string prefix, string password, string folder)
{
    var pfx = X509CertificateLoader.LoadPkcs12Collection(Secret(prefix + "_P12"),
        System.Text.Encoding.UTF8.GetString(Secret(prefix + "_PASSWORD")), X509KeyStorageFlags.EphemeralKeySet | X509KeyStorageFlags.Exportable);
    try
    {
        var cert = pfx.Single(c => c.HasPrivateKey);
        using var key = cert.GetRSAPrivateKey();
        if (key == null || cert.NotBefore.ToUniversalTime() > DateTime.UtcNow ||
            cert.NotAfter.ToUniversalTime() <= DateTime.UtcNow || cert.Issuer == cert.Subject)
            throw new InvalidDataException();
        var path = Path.Combine(folder, prefix + ".p12");
        File.WriteAllBytes(path, pfx.Export(X509ContentType.Pkcs12, password)!);
        return (path, cert.GetCertHashString(HashAlgorithmName.SHA256), cert.NotAfter.ToUniversalTime());
    }
    finally { foreach (var cert in pfx) cert.Dispose(); }
}

// Check each signature against the supplied leaf and every packaged file against
// its reference. Device eligibility and Samsung trust are checked by the TV.
static void VerifySignature(ZipArchive zip, string name, string expected)
{
    using var stream = zip.GetEntry(name)!.Open();
    var doc = new XmlDocument { PreserveWhitespace = true, XmlResolver = null };
    doc.Load(stream);
    var nodes = new XmlNamespaceManager(doc.NameTable);
    nodes.AddNamespace("ds", SignedXml.XmlDsigNamespaceUrl);
    var root = doc.DocumentElement!;
    var info = root.SelectSingleNode("ds:SignedInfo", nodes)!;
    byte[] Read(string query) => Convert.FromBase64String(root.SelectSingleNode(query, nodes)!.InnerText);
    using var leaf = X509CertificateLoader.LoadCertificate(Read("ds:KeyInfo/ds:X509Data/ds:X509Certificate"));
    if (leaf.GetCertHashString(HashAlgorithmName.SHA256) != expected) throw new InvalidDataException();
    var canonical = new XmlDsigExcC14NTransform();
    var signed = new XmlDocument { PreserveWhitespace = true };
    signed.LoadXml(info.OuterXml);
    canonical.LoadInput(signed);
    using var data = (Stream)canonical.GetOutput(typeof(Stream));
    using var key = leaf.GetRSAPublicKey()!;
    if (!key.VerifyData(data, Read("ds:SignatureValue"), HashAlgorithmName.SHA512, RSASignaturePadding.Pkcs1))
        throw new InvalidDataException();
    var digests = info.SelectNodes("ds:Reference", nodes)!.Cast<XmlElement>()
        .ToDictionary(e => e.GetAttribute("URI"), e => e["DigestValue"]!.InnerText);
    foreach (var entry in zip.Entries)
    {
        if (entry.Name == "signature1.xml" || entry.Name == name) continue;
        using var file = entry.Open();
        if (digests[entry.Name] != Convert.ToBase64String(SHA512.HashData(file))) throw new InvalidDataException();
    }
}
