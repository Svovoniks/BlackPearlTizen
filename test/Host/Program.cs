using BlackPearl.Core;
using BlackPearl.Desktop;

if (args is ["--portable", var metadata, var publicKey, var archive])
{
    var portable = TvRelease.Verify(File.ReadAllBytes(metadata), File.ReadAllText(publicKey), "portable", "0.3.198");
    portable.OpenPackage(File.ReadAllBytes(archive), null);
    Console.WriteLine(portable.Version);
    return;
}
if (args is ["--verify", var manifest, var key, var package])
{
    try
    {
        var release = TvRelease.Verify(File.ReadAllBytes(manifest), File.ReadAllText(key), "private", "0.3.197");
        release.OpenPackage(File.ReadAllBytes(package), Environment.GetEnvironmentVariable("TV_FEED_KEY"));
        Console.WriteLine(release.Version);
    }
    catch { Environment.ExitCode = 1; }
    return;
}
var root = Directory.CreateTempSubdirectory("pearl-tv-").FullName;
try
{
    var db = new LibraryStore(root);
    var devices = new Devices();
    using var host = new PhoneRemoteHost(new()
    {
        TvUpdateDirectory = args[2],
        AppVersion = "0.3.197",
        PcName = "Studio",
        HostKey = PhoneRemoteProtocol.NewHex(32),
        Server = "http://127.0.0.1:1",
        Store = devices,
        Features = PhoneLibrary.Features,
        Lan = new() { LoopbackOnly = true }
    });
    var items = Enumerable.Range(1, 54).Select(i => new MediaItem("id" + i, args[0], i == 1 ? "Tidal light" : $"Cinema {i}", "Movie", 2025,
        Overview: "A field test for the TV and phone clients.", DurationSeconds: 40, Poster: args[1]))
        .Concat(Enumerable.Range(1, 4).Select(i => new MediaItem("ep" + i, args[0], "Beacon", "Show", 2024,
            Series: "Beacon", Season: (i - 1) / 2 + 1, Episode: (i - 1) % 2 + 1, EpisodeTitle: "Signal " + i, DurationSeconds: 40, Poster: args[1])))
        .ToArray();
    db.Setting("queues", Wire.Serialize(new[] { new SavedQueue("q1", "Weeknight", ["id1", "id2", "id1"]) }));
    var library = new PhoneLibrary(db, () => host, action => action(), CancellationToken.None)
    {
        Items = () => items,
        WasWatched = id => db.Setting("watched:" + id) == "true",
        SetWatched = (item, v) => db.Setting("watched:" + item.Id, v ? "true" : "false"),
        MarkWatched = (item, _, _, v) => db.Setting("watched:" + item.Id, v ? "true" : "false"),
        Play = (_, _) => throw new Exception("TV started PC playback"),
        ProgressSaved = (item, p, final) => Console.WriteLine($"progress {p.ResumeMs} {final}"),
    };
    library.Attach(host);
    host.Changed += () =>
    {
        foreach (var tv in host.Phones.Where(p => p.Television))
            if (host.TvUpdateStatus(tv.Id) is string stage) Console.WriteLine("update " + stage);
    };
    host.Start();
    while (host.Lan?.State != "listening") await Task.Delay(50);
    Console.WriteLine($"ready {host.Lan.Port} {host.PcId} {devices.Phone.Id} {devices.Phone.Secret}");
    host.Paired += p => { host.AllowTvControl(p.Id, true); Console.WriteLine($"paired {p.Television}"); };
    while (await Console.In.ReadLineAsync() is string line)
    {
        if (line == "quit") break;
        if (line == "enroll-updates")
        {
            var target = host.Connected.Single(c => c.Television);
            Console.WriteLine("selected route " + System.Net.IPAddress.Parse(target.LocalPeer!).AddressFamily);
            var setup = new
            {
                address = target.LocalPeer,
                feed = new Uri(Path.Combine(args[2], "manifest.json")).AbsoluteUri,
                publicKey = File.ReadAllText(Path.Combine(args[2], "release-public.pem")),
                channel = "private",
                sdb = args[3],
                tizen = args[3]
            };
            File.WriteAllText(Path.Combine(args[2], target.PhoneId + ".json"), Wire.Serialize(setup));
            host.CheckTvUpdate(target.PhoneId);
            Console.WriteLine(line);
        }
        else if (line == "deny" || line == "allow") { host.AllowTvControl(devices.Phone.Id, line == "allow"); Console.WriteLine(line); }
        else if (line == "prepare") { foreach (var tv in host.Connected.Where(c => c.Television)) host.SendMessage(tv, new { type = "tv-prepare", nonce = "test" }); }
        else if (line == "resume") { foreach (var tv in host.Connected.Where(c => c.Television)) host.SendMessage(tv, new { type = "tv-update-error", message = "Update deferred." }); }
        else if (line == "revoke") { foreach (var tv in host.Phones.Where(p => p.Television)) host.Forget(tv.Id); }
        else Console.WriteLine("invite " + host.EnrollTv(line));
    }
    library.CloseStreams();
}
finally
{
    Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
    Directory.Delete(root, true);
}
sealed class Devices : IPairedPhoneStore
{
    public PairedPhone Phone = new(PhoneRemoteProtocol.NewHex(16), "Test phone", PhoneRemoteProtocol.NewHex(32), 0, 0, false, true);
    public IReadOnlyList<PairedPhone> Load() => [Phone];
    public void Save(IReadOnlyList<PairedPhone> value) { }
}
