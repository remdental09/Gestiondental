using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Text.Json;

internal sealed class SpeakDent : Form
{
    const string AppOrigin = "https://speakdent.cl";
    static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SpeakDent", "Desktop");
    static readonly string Consent = Path.Combine(Folder, "visual-v1");
    readonly WebView2 view = new() { Dock = DockStyle.Fill };
    readonly CheckBox enabled = new() { Enabled = false, AutoSize = true, Text = "Rescate visual automático de Niza", Padding = new Padding(8) };
    readonly Button stop = new() { Text = "Detener video", AutoSize = true, Visible = false };
    readonly FlowLayoutPanel bar = new() { Dock = DockStyle.Top, AutoSize = true };
    readonly System.Windows.Forms.Timer timer = new() { Interval = 250 };
    string? session;
    long deadline;
    bool capturing, ready;
    CoreWebView2 Core => view.CoreWebView2;

    static readonly Updates Updater = new(Folder);
    static readonly CancellationTokenSource Lifetime = new();

    static bool StartUpdate(string path)
    {
        try {
            using var app = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(path) {
                UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(path)!
            });
            return app != null;
        } catch { return false; }
    }

    [STAThread]
    static void Main(string[] args)
    {
        if (args is ["--verify-package", var expected]) {
            Environment.ExitCode = Updates.Current.ToString() == expected &&
                CoreWebView2Environment.GetAvailableBrowserVersionString().Length > 0 ? 0 : 1;
            return;
        }
        if (Updater.Launch(Environment.ProcessPath!, StartUpdate)) return;
        using var window = Updater.InUse();
        ApplicationConfiguration.Initialize();
        try { Application.Run(new SpeakDent()); }
        finally { Lifetime.Cancel(); }
    }

    static bool Trusted(string url) => Uri.TryCreate(url, UriKind.Absolute, out var u)
        && u.GetLeftPart(UriPartial.Authority) == AppOrigin && u.UserInfo.Length == 0;
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();
    bool CanCapture => ready && enabled.Checked && GetForegroundWindow() == Handle &&
        WindowState != FormWindowState.Minimized && Visible && Trusted(Core.Source);

    SpeakDent()
    {
        Text = "SpeakDent · " + Updates.Current.ToString(3);
        WindowState = FormWindowState.Maximized;
        bar.Controls.AddRange([enabled, stop]);
        Controls.Add(view);
        Controls.Add(bar);
        enabled.Checked = File.Exists(Consent);
        enabled.Click += (_, _) => {
            if (enabled.Checked && MessageBox.Show(this,
                "Cuando Niza se atasque, GPT-Live podrá ver hasta 12 segundos de esta ventana, incluidos datos clínicos visibles. Puede generar consumo adicional. El permiso se recuerda en este perfil de Windows hasta desmarcar la opción. ¿Activar?",
                "Rescate visual de SpeakDent", MessageBoxButtons.YesNo, MessageBoxIcon.Information, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                enabled.Checked = false;
            try {
                if (enabled.Checked) File.WriteAllText(Consent, "1");
                else File.Delete(Consent);
            } catch {
                enabled.Checked = false;
                MessageBox.Show(this, "No se pudo actualizar la preferencia en disco. El video queda apagado en esta ventana.");
            }
            End();
            Notify();
        };
        stop.Click += (_, _) => End();
        Deactivate += (_, _) => End();
        FormClosing += (_, _) => { ready = false; End(); timer.Dispose(); };
        timer.Tick += async (_, _) => await Frame();
        Shown += async (_, _) => {
            try {
                Directory.CreateDirectory(Folder);
                var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Folder, "WebView"));
                await view.EnsureCoreWebView2Async(environment);
                Core.Settings.AreHostObjectsAllowed = false;
                Core.Settings.AreDevToolsEnabled = false;
                Core.NavigationStarting += (_, e) => {
                    End();
                    if (!Trusted(e.Uri)) { e.Cancel = true; return; }
                    ready = false;
                };
                Core.NavigationCompleted += (_, e) => ready = e.IsSuccess && Trusted(Core.Source);
                Core.NewWindowRequested += (_, e) => e.Handled = true;
                Core.ProcessFailed += (_, _) => { ready = false; End(); };
                Core.WebMessageReceived += (sender, e) => {
                    if (!Trusted(e.Source) || !Trusted(Core.Source)) return;
                    string msg;
                    try { msg = e.TryGetWebMessageAsString(); } catch { return; }
                    if (msg == "niza.status") { Notify(); return; }
                    if (msg == "niza.end:" + session) { End(); return; }
                    if (!msg.StartsWith("niza.start:", StringComparison.Ordinal) || !Guid.TryParseExact(msg[11..], "D", out _)) return;
                    if (!CanCapture || session != null) { Send(new { id = msg[11..], ended = true }); return; }
                    session = msg[11..];
                    deadline = Environment.TickCount64 + 12000;
                    stop.Visible = true;
                    bar.BackColor = Color.MistyRose;
                    Text = "SpeakDent · Video activo para Niza";
                    timer.Start();
                    _ = Frame();
                };
                await Core.AddScriptToExecuteOnDocumentCreatedAsync(
                    "if(window===top && location.origin==='https://speakdent.cl') Object.defineProperty(window,'speakDentDesktop',{value:1})");
                enabled.Enabled = true;
                Core.Navigate(AppOrigin);
                _ = Task.Run(async () => {
                    try { Updater.Confirm(Environment.ProcessPath!); }
                    catch { /* La descarga puede reintentarse incluso si falla la limpieza. */ }
                    await Updater.MonitorAsync(Lifetime.Token);
                });
            } catch {
                MessageBox.Show(this, "No se pudo abrir SpeakDent. Comprueba la instalación de Microsoft Edge WebView2.");
                Close();
            }
        };
    }

    void Send(object data)
    {
        try { if (!IsDisposed && Trusted(Core.Source)) Core.PostWebMessageAsJson(JsonSerializer.Serialize(data)); }
        catch (Exception) { ready = false; End(); }
    }
    void Notify() => Send(new { nizaEnabled = enabled.Checked });
    void End()
    {
        if (session is not string id) return;
        session = null;
        timer.Stop();
        stop.Visible = false;
        bar.BackColor = SystemColors.Control;
        Text = "SpeakDent · " + Updates.Current.ToString(3);
        if (ready) Send(new { id, ended = true });
    }

    async Task Frame()
    {
        if (session is not string id) return;
        if (!CanCapture || Environment.TickCount64 >= deadline) { End(); return; }
        if (capturing) return;
        capturing = true;
        try {
            using var bytes = new MemoryStream();
            await Core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Jpeg, bytes);
            if (session != id) return;
            if (!CanCapture || Environment.TickCount64 >= deadline) { End(); return; }
            Send(new { id, jpeg = Convert.ToBase64String(bytes.GetBuffer(), 0, (int)bytes.Length) });
        } catch { if (session == id) End(); }
        finally { capturing = false; }
    }
}
