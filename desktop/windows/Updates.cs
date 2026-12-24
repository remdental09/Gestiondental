using System.Security.Cryptography;
using System.Text.Json;

// El ejecutable descargado por el usuario sigue siendo el punto de entrada.
// Los binarios del usuario y su perfil WebView2 nunca se reemplazan en uso.
internal sealed class Updates(string root, Version? installed = null)
{
    internal sealed record Release(string Version, long Bytes, string Sha256);
    internal const int Part = 16 * 1024 * 1024;
    const string Origin = "https://speakdent.cl/_next/static/speakdent-win/";
    static readonly HttpClient Client = new(new HttpClientHandler {
        AllowAutoRedirect = false, UseCookies = false
    }) { Timeout = TimeSpan.FromMinutes(5) };
    readonly string dir = Path.Combine(root, "updates-v1");
    string Slot(string name) => Path.Combine(dir, name + ".json");
    string Binary(Release r) => Path.Combine(dir, r.Sha256, "SpeakDent.exe");
    internal static Version Current => typeof(Updates).Assembly.GetName().Version!;
    readonly Version running = installed ?? Current;
    static bool Valid(Release r) => r.Bytes is > 0 and <= 160L * 1024 * 1024
        && r.Sha256 is { Length: 64 } && r.Sha256.All(char.IsAsciiHexDigitUpper)
        && Version.TryParse(r.Version, out var v) && v.Revision == 0 && v.ToString() == r.Version;
    Release? Read(string name)
    {
        try {
            var r = JsonSerializer.Deserialize<Release>(File.ReadAllBytes(Slot(name)));
            return r != null && Valid(r) ? r : null;
        } catch { return null; }
    }
    void Write(string name, Release r)
    {
        string temp = Slot(name) + ".tmp";
        File.WriteAllBytes(temp, JsonSerializer.SerializeToUtf8Bytes(r));
        File.Move(temp, Slot(name), true);
    }
    bool Verified(Release r)
    {
        try {
            using var file = File.OpenRead(Binary(r));
            return file.Length == r.Bytes && Convert.ToHexString(SHA256.HashData(file)) == r.Sha256;
        } catch { return false; }
    }
    FileStream Lock(string name, FileShare access = FileShare.None)
    {
        Directory.CreateDirectory(dir);
        return File.Open(Path.Combine(dir, name + ".lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, access);
    }

    // Se conserva abierta durante toda la vida de cada ventana.
    internal FileStream? InUse()
    {
        for (int i = 0; i < 10; i++) {
            try { return Lock("windows", FileShare.ReadWrite); }
            catch (IOException) { Thread.Sleep(25); }
            catch { break; }
        }
        return null;
    }

    internal bool Launch(string exe, Func<string,bool> start)
    {
        try {
            if (Read("trial") is Release testing && string.Equals(exe, Binary(testing), StringComparison.OrdinalIgnoreCase)) return false;
            using var gate = Lock("launch");
            var active = Read("active");
            var current = active != null && new Version(active.Version) > running ? active : null;
            var floor = current == null ? running : new Version(current.Version);
            var next = Read("pending");
            using var windows = ExclusiveIfIdle();
            if (windows != null) {
                // Un arranque que no inicializó WebView2 no pasa a ser la versión activa.
                if (Read("trial") is Release failed) {
                    Write("rejected", failed);
                    File.Delete(Slot("trial"));
                }
                if (next != null && new Version(next.Version) > floor && Read("rejected") != next) {
                    if (Verified(next)) {
                        File.Move(Slot("pending"), Slot("trial"), true);
                        windows.Dispose();
                        if (start(Binary(next))) return true;
                        Write("rejected", next);
                        File.Delete(Slot("trial"));
                    } else File.Delete(Slot("pending"));
                }
            }
            windows?.Dispose();
            return current != null && Verified(current) && start(Binary(current));
        } catch { return false; }
    }
    FileStream? ExclusiveIfIdle()
    {
        try { return Lock("windows"); } catch (IOException) { return null; }
    }

    internal void Confirm(string exe)
    {
        if (Read("trial") is Release trial && string.Equals(exe, Binary(trial), StringComparison.OrdinalIgnoreCase)
            && new Version(trial.Version) == running)
        {
            File.Move(Slot("trial"), Slot("active"), true);
            // Solo retirar ejecutables antiguos propios después de iniciar la nueva versión.
            using var gate = Lock("download");
            foreach (string folder in Directory.EnumerateDirectories(dir)) {
                string hash = Path.GetFileName(folder);
                if (hash.Length != 64 || !hash.All(char.IsAsciiHexDigitUpper) || hash == trial.Sha256 ||
                    hash == Read("pending")?.Sha256) continue;
                try {
                    if (File.GetAttributes(folder).HasFlag(FileAttributes.ReparsePoint)) continue;
                    File.Delete(Path.Combine(folder, "SpeakDent.exe"));
                    Directory.Delete(folder);
                } catch { /* Una ventana aún podría estar usándolo. */ }
            }
        }
    }

    internal async Task MonitorAsync(CancellationToken token)
    {
        while (!token.IsCancellationRequested) {
            try {
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
                deadline.CancelAfter(TimeSpan.FromMinutes(10));
                await Download(Client, deadline.Token);
            } catch (Exception) { /* El siguiente ciclo reintenta sin afectar la consulta. */ }
            await Task.Delay(TimeSpan.FromHours(6), token);
        }
    }

    internal async Task Download(HttpClient client, CancellationToken token)
    {
        using var gate = Lock("download");
        string temp = Path.Combine(dir, "partial.tmp");
        File.Delete(temp);
        using var response = await client.GetAsync(Origin + "latest.json", HttpCompletionOption.ResponseHeadersRead, token);
        if (response.StatusCode != System.Net.HttpStatusCode.OK) return;
        await response.Content.LoadIntoBufferAsync(4096, token);
        var r = JsonSerializer.Deserialize<Release>(await response.Content.ReadAsByteArrayAsync(token));
        if (r == null || !Valid(r) || new Version(r.Version) <= running || Read("rejected") == r) return;
        foreach (string slot in new[]{"active","trial","pending"})
            if (Read(slot) is Release other && new Version(other.Version) >= new Version(r.Version)) return;
        try {
            using (var output = File.Create(temp)) {
                for (long offset = 0; offset < r.Bytes; offset += Part) {
                    string url = Origin + r.Sha256 + "/" + (offset / Part) + ".bin";
                    using var part = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, token);
                    if (part.StatusCode != System.Net.HttpStatusCode.OK) return;
                    long size = Math.Min(Part, r.Bytes - offset);
                    await part.Content.LoadIntoBufferAsync(size, token);
                    await part.Content.CopyToAsync(output, token);
                    if (output.Length != offset + size) return;
                }
                output.Position = 0;
                if (Convert.ToHexString(await SHA256.HashDataAsync(output, token)) != r.Sha256) return;
            }
            token.ThrowIfCancellationRequested();
            Directory.CreateDirectory(Path.GetDirectoryName(Binary(r))!);
            File.Move(temp, Binary(r), true);
            Write("pending", r);
        } finally { File.Delete(temp); }
    }
}
