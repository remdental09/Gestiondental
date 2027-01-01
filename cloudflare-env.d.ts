declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    /** Cloudflare Email Service (envío desde speakdent.cl). */
    EMAIL?: { send(message: { from: string | { email: string; name?: string }; to: string; replyTo?: string; subject: string; html?: string; text?: string }): Promise<unknown> };
    BUCKET?: R2Bucket;
    BACKUP_BUCKET?: R2Bucket;
    /** Workers AI. Declarado en wrangler.cloudflare.jsonc; en local puede no existir. */
    AI?: Ai;
    /** Clave opcional de OpenAI, configurada como secreto del Worker. */
    OPENAI_API_KEY?: string;
    /** Clave de navegador (restringida a speakdent.cl) del selector de archivos de Google Drive del módulo CAD/CAM; sin ella el selector no se ofrece. */
    GOOGLE_PICKER_API_KEY?: string;
    /** Modelo de bajo costo para corrección de texto; por defecto gpt-4o-mini. */
    OPENAI_TEXT_MODEL?: string;
    /** Modelo de transcripción de audio; por defecto gpt-transcribe. */
    OPENAI_TRANSCRIPTION_MODEL?: string;
    /** Vocabulario del transcriptor del dictado: «amplio» (por defecto) o «base» para volver a las pistas curadas. */
    DICTATION_VOCABULARY?: string;
    /** Modelo de OpenAI de respaldo para estructurar el dictado; por defecto gpt-4o-mini. */
    OPENAI_STRUCTURE_MODEL?: string;
    /** Modelo que «piensa» por Niza (delegación de GPT-Live); por defecto gpt-6-luna. */
    NIZA_DELEGATION_MODEL?: string;
    /** Esfuerzo de razonamiento de Niza: none, minimal, low, medium, high o xhigh; por defecto high. */
    NIZA_REASONING_EFFORT?: string;
    /** «1» enciende el vademécum de Niza (dosis habituales con fuente). Borrador: apagado hasta que se revise la tabla. */
    NIZA_VADEMECUM?: string;
    /** Correos (separados por coma) que usan el agente de dictado con herramientas; vacío = nadie. */
    DICTATION_AGENT_EMAILS?: string;
    /** Correos (separados por coma) con tope diario de IA más alto (desarrollo y lotes); vacío = nadie. */
    AI_DEVELOPER_EMAILS?: string;
    AI_DEVELOPER_DAILY_CALLS?: string;
    AI_DEVELOPER_DAILY_TOKENS?: string;
    ACCESS_TEAM_DOMAIN?: string;
    ACCESS_POLICY_AUD?: string;
    ACCESS_ALLOWED_EMAIL?: string;
    CLINIC_OWNER_ID?: string;
    /** JSON correo → { ownerId, name }: una cuenta independiente por correo autorizado. */
    CLINIC_OWNERS?: string;
  }
}

/** Importar un archivo como dirección (Vite), p. ej. el lector de códigos en WebAssembly. */
declare module "*?url" {
  const url: string;
  export default url;
}
