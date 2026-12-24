using System.Security.Cryptography;
using System.Text.Json;

static void Check(bool value) { if (!value) throw new Exception("Falló la comprobación del actualizador"); }
string root = Directory.CreateTempSubdirectory("speakdent-check-").FullName;
try {
    var app = new Updates(root);
    var server = new Server();
    using var http = new HttpClient(server);
    string consent = Path.Combine(root, "visual-v1"), profile = Path.Combine(root,"WebView","estado");
    Directory.CreateDirectory(Path.GetDirectoryName(profile)!);
    File.WriteAllText(consent,"1");
    File.WriteAllText(profile,"prueba");
    string? launched = null;
    bool Start(string path) { launched = path; return true; }
    async Task Download() => await app.Download(http, CancellationToken.None);
    server.Version = "1.0.0.0";
    await Download();
    Check(server.Parts == 0);
    server.Version = "2.0.0.0";
    server.Corrupt = true;
    await Download();
    Check(!app.Launch("original", Start));
    server.Corrupt = false;
    using (app.InUse() ?? throw new Exception()) {
        await Download();
        Check(!app.Launch("original", Start));
        Check(launched == null);
    }
    Check(app.Launch("original", Start) && File.ReadAllBytes(launched!).SequenceEqual(server.Bytes));
    Check(!app.Launch(launched!, Start));
    // Simular una versión que no alcanza a inicializar el visor.
    Check(!app.Launch("original", Start));
    await Download();
    Check(!app.Launch("original", Start));
    server.Version = "3.0.0.0";
    server.Bytes[0]++;
    await Download();
    Check(app.Launch("original", Start));
    string active = launched!;
    var updated = new Updates(root, new Version("3.0.0.0"));
    updated.Confirm(active);
    Check(!updated.Launch(active, Start));
    launched = null;
    Check(app.Launch("original", Start) && launched == active);
    server.Version = "4.0.0.0";
    server.Bytes[0]++;
    await updated.Download(http, CancellationToken.None);
    using (updated.InUse() ?? throw new Exception()) {
        Check(app.Launch("original", Start) && launched == active);
    }
    Check(app.Launch("original", Start) && launched != active);
    Check(app.Launch("original", Start) && launched == active);
    Check(File.ReadAllText(consent) == "1" && File.ReadAllText(profile) == "prueba");
    Console.WriteLine("Actualización en segundo plano, integridad, espera, recuperación y permisos correctos.");
} finally { Directory.Delete(root, recursive:true); }

sealed class Server : HttpMessageHandler
{
    internal string Version = "";
    internal byte[] Bytes = new byte[Updates.Part+3];
    internal int Parts;
    internal bool Corrupt;
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage message, CancellationToken token)
    {
        string hash = Convert.ToHexString(SHA256.HashData(Bytes));
        string prefix = "https://speakdent.cl/_next/static/speakdent-win/";
        string url = message.RequestUri!.AbsoluteUri;
        byte[] body;
        if (url == prefix + "latest.json")
            body = JsonSerializer.SerializeToUtf8Bytes(new Updates.Release(Version, Bytes.Length, hash));
        else {
            Parts++;
            body = url == prefix + hash + "/0.bin" ? Bytes[..Updates.Part] :
                url == prefix + hash + "/1.bin" ? Bytes[Updates.Part..] : throw new Exception("Ruta imprevista");
            if (Corrupt) body[0]++;
        }
        return Task.FromResult(new HttpResponseMessage {Content = new ByteArrayContent(body)});
    }
}
