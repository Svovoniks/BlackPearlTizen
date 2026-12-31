using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using System.Xml.Linq;

// CI signs the exact public archive. Samsung keys stay on the Windows PC.
const string appId = "BPearlTV01.BlackPearl";
const int limit = 32 * 1024 * 1024;
var stage = "input validation";
try
{
    if (args is not ["--portable", var input, var output] || Directory.Exists(output) || new FileInfo(input).Length > limit)
        throw new InvalidDataException();
    var archive = File.ReadAllBytes(input);
    string version;
    using (var zip = new ZipArchive(new MemoryStream(archive), ZipArchiveMode.Read))
    {
        string[] files = ["NOTICE.txt", "OFL.txt", "SourceSerif4.ttf", "config.xml", "icon.png", "index.html", "tv.css", "tv.js"];
        if (archive.Length > limit || !zip.Entries.Select(e => e.FullName).Order(StringComparer.Ordinal).SequenceEqual(files) ||
            zip.Entries.Any(e => e.Length is <= 0 or > limit) || zip.Entries.Sum(e => e.Length) > limit ||
            zip.GetEntry("config.xml")!.Length > 65536)
            throw new InvalidDataException();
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
    var name = $"BlackPearl-{version}-portable.zip";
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
catch
{
    Console.Error.WriteLine($"TV release stopped during {stage}. Check the archive and publisher key.");
    return 1;
}

static byte[] Secret(string name) =>
    Convert.FromBase64String(Environment.GetEnvironmentVariable(name) ?? throw new InvalidDataException());
