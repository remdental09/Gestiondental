// Selector de archivos de Google Drive (Google Picker). Con el permiso drive.file, lo que el profesional elige aquí
// queda accesible para la app, sin copiarlo.
export type PickedFile = { id: string; name: string };
type PickerResult = Record<string, unknown>;
type Builder = {
  addView(view: unknown): Builder; enableFeature(feature: unknown): Builder; setOAuthToken(token: string): Builder; setDeveloperKey(key: string): Builder;
  setAppId(id: string): Builder; setOrigin(origin: string): Builder; setLocale(locale: string): Builder; setTitle(title: string): Builder;
  setCallback(callback: (result: PickerResult) => void): Builder; build(): { setVisible(visible: boolean): void };
};
type DocsView = { setIncludeFolders(on: boolean): DocsView; setSelectFolderEnabled(on: boolean): DocsView; setOwnedByMe(on: boolean): DocsView; setLabel(label: string): DocsView; setMode(mode: unknown): DocsView };
type PickerApi = {
  PickerBuilder: new () => Builder; DocsView: new (id?: unknown) => DocsView; DocsUploadView: new () => unknown; DocsViewMode: { LIST: unknown }; ViewId: { DOCS: unknown }; Feature: { MULTISELECT_ENABLED: unknown };
  Action: { PICKED: string; CANCEL: string }; Response: { ACTION: string; DOCUMENTS: string }; Document: { ID: string; NAME: string };
};
type Page = { gapi?: { load(name: string, callback: () => void): void }; google?: { picker?: PickerApi } };
const page = () => window as unknown as Page;

let loading: Promise<PickerApi> | null = null;
function loadPicker(): Promise<PickerApi> {
  loading ??= new Promise<PickerApi>((resolve, reject) => {
    const ready = () => page().gapi!.load("picker", () => { const api = page().google?.picker; if (api) resolve(api); else reject(new Error("picker")); });
    if (page().gapi) { ready(); return; }
    const script = document.createElement("script");
    script.src = "https://apis.google.com/js/api.js"; script.async = true;
    script.onload = ready; script.onerror = () => reject(new Error("script"));
    document.head.appendChild(script);
  }).catch(reason => { loading = null; throw reason; });
  return loading;
}

/** Abre el selector y devuelve los archivos elegidos ([] si se cierra sin elegir). */
export async function pickDriveFiles(config: { apiKey: string; appId: string; accessToken: string }): Promise<PickedFile[]> {
  const api = await loadPicker();
  return new Promise<PickedFile[]>(resolve => {
    // Como en Drive: «Mi unidad» con sus carpetas para entrar en ellas (solo se pueden elegir archivos), «Compartidos conmigo» y «Subir»
    // para traer un archivo desde el computador. Lo que se sube o elige queda accesible para la app (drive.file).
    const drive = new api.DocsView(api.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false).setOwnedByMe(true).setMode(api.DocsViewMode.LIST).setLabel("Mi unidad");
    const shared = new api.DocsView(api.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false).setOwnedByMe(false).setMode(api.DocsViewMode.LIST).setLabel("Compartidos conmigo");
    const picker = new api.PickerBuilder().addView(drive).addView(shared).addView(new api.DocsUploadView()).enableFeature(api.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(config.accessToken).setDeveloperKey(config.apiKey).setAppId(config.appId)
      .setOrigin(`${window.location.protocol}//${window.location.host}`).setLocale("es").setTitle("Elige los escaneos o diseños")
      .setCallback(result => {
        const action = result[api.Response.ACTION];
        if (action === api.Action.PICKED) {
          const docs = (result[api.Response.DOCUMENTS] as Array<Record<string, unknown>> | undefined) ?? [];
          resolve(docs.map(doc => ({ id: String(doc[api.Document.ID] ?? ""), name: String(doc[api.Document.NAME] ?? "") })).filter(doc => doc.id));
        } else if (action === api.Action.CANCEL) resolve([]);
      }).build();
    picker.setVisible(true);
  });
}
