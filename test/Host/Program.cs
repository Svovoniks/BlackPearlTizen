using BlackPearl.Core;
using BlackPearl.Desktop;

if (args is ["--portable", var metadata, var publicKey, var archive])
{
    try
    {
        var release = TvRelease.Verify(File.ReadAllBytes(metadata), File.ReadAllText(publicKey), "0.3.198");
        release.ValidatePortable(File.ReadAllBytes(archive));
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
        TvUpdateDirectory = root,
        AppVersion = "0.3.198",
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
        MarkWatched = (item, level, season, v) =>
        {
            var targets = level is "series" or "season"
                ? items.Where(e => item.Series != null && e.Series == item.Series && (level == "series" || (e.Season ?? -1) == season))
                : [item];
            foreach (var target in targets) db.Setting("watched:" + target.Id, v ? "true" : "false");
        },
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
        if (line == "check-without-profile")
        {
            var target = host.Connected.Single(c => c.Television);
            // A retired PowerShell file must have no effect on an ordinary pairing.
            File.WriteAllText(Path.Combine(root, target.PhoneId + ".json"), "invalid old settings");
            host.CheckTvUpdate(target.PhoneId);
            Console.WriteLine(line);
        }
        else if (line == "deny" || line == "allow") { host.AllowTvControl(devices.Phone.Id, line == "allow"); Console.WriteLine(line); }
        else if (line is "prepare" or "manual-prepare")
        {
            foreach (var tv in host.Connected.Where(c => c.Television))
                host.SendMessage(tv, new { type = "tv-prepare", nonce = "test", manual = line == "manual-prepare" });
            Console.WriteLine(line);
        }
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
