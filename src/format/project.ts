/**
 * Las proyecciones cortas de cada entidad.
 *
 * TRAMPA 7 DEL ROADMAP: las respuestas del API son enormes y el contexto se paga. Una
 * `Publication` trae `publication_errors`, `extra_data`, `publication_stats` y la cuenta **poblada
 * entera**; treinta publicaciones son decenas de miles de tokens, el listado se come la ventana y
 * el modelo se queda sin sitio para pensar.
 *
 * La regla, sin excepciones: **toda herramienta de listado devuelve una proyección corta** —id,
 * red, estado, fecha y las primeras palabras del texto—, con `limit` por defecto 10 y tope 50. La
 * ficha completa se pide por id, y una a una.
 *
 * Y cuando se trunca, **se dice que se ha truncado y cuántos quedan**: un truncado silencioso es
 * exactamente cómo un modelo llega a decirle a alguien «no tienes más publicaciones».
 */
import {
    account as populatedAccount,
    accountId,
    messageContact,
    type Account,
    type Comment,
    type Conversation,
    type Message,
    type Organization,
    type PlanUse,
    type Publication,
    type TopPublication,
    type Upload,
} from "planvortex";
import { wrapUntrusted } from "./untrusted.js";

/** Lo que devuelve un listado si nadie dice otra cosa. */
export const DEFAULT_LIMIT = 10;
/** Y lo máximo que puede pedir, aunque lo pida. */
export const MAX_LIMIT = 50;

/** Cuánto texto de una publicación entra en un listado. Lo justo para reconocerla. */
const SNIPPET = 140;

/** El `limit` que de verdad se usa: nunca 0, nunca más de {@link MAX_LIMIT}. */
export function clampLimit(limit: number | undefined): number {
    if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIMIT;
    return Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

/** Las primeras palabras, con el corte dicho en voz alta. */
export function snippet(text: string | undefined, max = SNIPPET): string {
    if (!text) return "";
    const clean = text.replace(/\s+/g, " ").trim();
    return clean.length <= max ? clean : `${clean.slice(0, max)}…`;
}

/**
 * La coletilla de un listado. Nunca se calla un truncado: si el total no se conoce, se dice que
 * puede haber más, que es la verdad y no cuesta nada.
 */
export function paginationNote(shown: number, total: number | undefined, offset = 0): string {
    if (total === undefined) {
        return shown === 0 ? "No results." : `Showing ${shown}. There may be more.`;
    }
    const seen = offset + shown;
    if (seen >= total) return shown === 0 ? "No results." : `Showing all ${total}.`;
    return `Showing ${shown} of ${total}. ${total - seen} more — call again with offset ${seen}.`;
}

export interface OrganizationView {
    id: string;
    name: string;
}

export function projectOrganization(organization: Organization): OrganizationView {
    return { id: organization._id, name: organization.name };
}

/** Lo que enseña `get_plan_use`: lo mismo que manda el servidor, sin el espacio y con el tope del día. */
export interface PlanUseView {
    limits: Record<string, unknown>;
    used: Record<string, unknown>;
    assigned: Record<string, unknown>;
    daily_upload?: { used_mb: number; limit_mb: number; resets_at: string };
    /** Las respuestas del mes desde la bandeja. `limit: null` = sin tope (los planes de pago). */
    replies?: { used: number; limit: number | null; resets_at: string };
}

/**
 * El consumo del plan, con dos arreglos.
 *
 * - **Fuera `space`.** Ningún plan limita el espacio desde diciembre de 2026. En `used` es un número
 *   de BYTES sin unidad, y un servidor anterior manda todavía su límite en GB: las dos cosas le
 *   cuentan al modelo un tope que no existe.
 * - **Dentro, el tope de subida del día**, que sí existe. Va en `limits` y en `used`, que son
 *   registros abiertos, y no como una clave nueva al lado: el esquema de salida no admite claves de
 *   más, y un plugin de ChatGPT ya publicado conserva el esquema con el que se aprobó.
 *
 * - **Dentro, las respuestas del mes** (fase 56 del servidor): en el plan gratuito contestar desde la
 *   bandeja tiene un cupo al mes, comentarios y mensajes juntos. Mismo sitio que el tope del día, y
 *   `"unlimited"` en vez de `null` en los planes de pago: un `null` en `limits` se lee como «no sé».
 *
 * `daily_upload` y `replies` se leen a mano: `planvortex` 0.14 no los tipa, y un servidor anterior no
 * los manda.
 */
export function projectPlanUse(use: PlanUse): PlanUseView {
    const daily = (use as { daily_upload?: { used: number; limit: number; resets_at: string } }).daily_upload;
    const daily_upload = daily && {
        used_mb: toMegabytes(daily.used),
        limit_mb: toMegabytes(daily.limit),
        resets_at: daily.resets_at,
    };
    const replies = (use as { replies?: { used: number; limit: number | null; resets_at: string } }).replies;
    const view: PlanUseView = {
        limits: withoutSpace(use.limits),
        used: withoutSpace(use.actual_use),
        assigned: withoutSpace(use.actual_asigned),
    };
    if (daily_upload) {
        view.limits = {
            ...view.limits,
            daily_upload_mb: daily_upload.limit_mb,
            daily_upload_resets_at: daily_upload.resets_at,
        };
        view.used = { ...view.used, daily_upload_mb: daily_upload.used_mb };
        view.daily_upload = daily_upload;
    }
    if (replies) {
        view.limits = {
            ...view.limits,
            replies_this_month: replies.limit ?? "unlimited",
            replies_resets_at: replies.resets_at,
        };
        view.used = { ...view.used, replies_this_month: replies.used };
        view.replies = { used: replies.used, limit: replies.limit, resets_at: replies.resets_at };
    }
    return view;
}

function withoutSpace(resources: object): Record<string, unknown> {
    return Object.fromEntries(Object.entries(resources).filter(([name]) => name !== "space"));
}

/** Con un decimal, y hacia arriba: «0» con algo subido, o un hueco que no existe, sería mentira. */
export function toMegabytes(bytes: number): number {
    return Math.ceil((bytes / 1024 / 1024) * 10) / 10;
}

export interface AccountView {
    id: string;
    social_network: string;
    name: string;
    username?: string;
    followers?: number;
    /** `0` es «bien». Cualquier otro número es el código del catálogo que explica por qué falla. */
    error_code: number;
    /** Lo que de verdad se pregunta: ¿puedo publicar con esta cuenta ahora mismo? */
    healthy: boolean;
    /**
     * Sólo en un PERFIL PERSONAL de LinkedIn, y sólo a `true`. Publica y tiene estadísticas, pero
     * no bandeja de comentarios (error 2600): sin esto el modelo no tiene forma de saber, mirando
     * el listado, cuál de las cuentas de LinkedIn es la persona y cuál la página.
     */
    personal_profile?: true;
    /**
     * Sólo en TikTok: si la bandeja de comentarios funciona en ESA cuenta. Los comentarios de
     * TikTok son una segunda autorización (TikTok API for Business) que alguien activa en el
     * panel; sin ella la cuenta publica y da el 2600 en todo lo de comentarios. `false` cubre
     * las dos cosas que el modelo tiene que contar igual: nunca se activaron, o se cayeron (2804).
     */
    tiktok_comments?: boolean;
}

/**
 * `extra_data` leído a mano: el `Account` de `planvortex` 0.14 todavía no lo tipa (llega con la
 * siguiente), y el servidor lo manda igual.
 */
function isPersonalProfile(account: Account): boolean {
    const extra = (account as { extra_data?: { is_personal_profile?: unknown } }).extra_data;
    return extra?.is_personal_profile === true;
}

/**
 * `extra_data.tiktok_business` leído a mano, como el perfil de LinkedIn: el `Account` de
 * `planvortex` 0.14 no lo tipa. `undefined` fuera de TikTok, para no pintar el campo allí.
 */
function tiktokComments(account: Account): boolean | undefined {
    if (String(account.social_network) !== "tiktok") {
        return undefined;
    }
    const state = (
        account as { extra_data?: { tiktok_business?: { comments?: unknown; error_code?: unknown } } }
    ).extra_data?.tiktok_business;
    return state?.comments === true && !state.error_code;
}

export function projectAccount(account: Account): AccountView {
    const tiktok = tiktokComments(account);
    return {
        id: account._id,
        social_network: String(account.social_network),
        name: account.name,
        ...(account.username === undefined ? {} : { username: account.username }),
        ...(account.followers_count === undefined ? {} : { followers: account.followers_count }),
        error_code: account.error_code,
        healthy: !account.error_code,
        ...(isPersonalProfile(account) ? { personal_profile: true as const } : {}),
        ...(tiktok === undefined ? {} : { tiktok_comments: tiktok }),
    };
}

export interface PublicationView {
    id: string;
    social_network: string;
    state: string;
    publication_type: string;
    publish_date?: string;
    text: string;
    id_account: string;
    /** Cuántos motivos de fallo trae. El detalle se pide con `get_publication`. */
    errors: number;
    url?: string;
}

export function projectPublication(publication: Publication): PublicationView {
    return {
        id: publication._id,
        social_network: String(publication.social_network),
        state: String(publication.state),
        publication_type: String(publication.publication_type),
        ...(publication.publish_date === undefined ? {} : { publish_date: publication.publish_date }),
        text: snippet(publication.text),
        id_account: accountId(publication),
        errors: publication.publication_errors?.length ?? 0,
        ...(publication.url === undefined ? {} : { url: publication.url }),
    };
}

/**
 * Lo que manda el servidor desde diciembre de 2026 y `planvortex` 0.14 todavía no tipa: el grupo al
 * que pertenece (para medir varias juntas) y por dónde se creó. Al subir la dependencia, sobra.
 */
interface PublicationLabels {
    group?: { _id: string; name: string };
    origin?: { surface: string; agent?: string };
}

/**
 * El grupo de una publicación, para el TEXTO de un resultado y nunca para el estructurado.
 *
 * No es una clave de {@link PublicationView} a propósito: ese es el `outputSchema` de cuatro
 * herramientas, y el plugin publicado en ChatGPT valida contra la copia que se aprobó en su día, sin
 * propiedades de más. Una clave nueva ahí rompe las cuatro para quien lo tenga instalado.
 */
export function publicationGroupLine(publication: Publication): { group?: string } {
    const { group } = publication as Publication & PublicationLabels;
    return group?.name ? { group: group.name } : {};
}

/** Por dónde se creó, en una palabra legible: `mcp_hosted (claude)`. Sin el id de la app, que no sirve de nada aquí. */
function createdFrom(publication: Publication): { created_from?: string } {
    const { origin } = publication as Publication & PublicationLabels;
    if (!origin?.surface) return {};
    return { created_from: origin.agent ? `${origin.surface} (${origin.agent})` : origin.surface };
}

/**
 * La ficha entera de UNA publicación. Sigue sin ser el objeto crudo: `extra_data` y la cuenta
 * poblada entera no le dicen nada a un modelo, y `publication_errors` —que es justo lo que se viene
 * a mirar— sí.
 *
 * Tampoco lleva el id que le dio la RED (`external_identifier`): ninguna herramienta lo consume, el
 * enlace ya va en `url`, y un id opaco que no sirve para la llamada siguiente es de lo que las dos
 * revisiones piden quitar (trampa 13 de chatgpt.md). El del comentario se quitó por lo mismo.
 */
export function projectPublicationDetail(publication: Publication): Record<string, unknown> {
    const populated = populatedAccount(publication);
    return {
        ...projectPublication(publication),
        text: publication.text ?? "",
        ...(publication.title === undefined ? {} : { title: publication.title }),
        ...(publication.name === undefined ? {} : { name: publication.name }),
        account: populated ? projectAccount(populated) : undefined,
        files: (publication.files ?? []).map(projectUpload),
        retries: publication.retries,
        publication_errors: (publication.publication_errors ?? []).map((detail) => ({
            code: detail.code,
            message: detail.message,
        })),
        ...publicationGroupLine(publication),
        ...createdFrom(publication),
        //Qué generó la IA (fase 16 del servidor, AI Act art. 50). Ausente = nada: se omite en vez de
        //mandar dos `false`, que el modelo leería como una afirmación de que alguien lo comprobó. Desde
        //diciembre de 2026 trae `text_source`: `planvortex` (el planificador) o `user` (lo declaró
        //quien la creó, con `written_with_assistant`).
        ...(publication.ai_generated === undefined ? {} : { ai_generated: publication.ai_generated }),
    };
}

export interface UploadView {
    id: string;
    name: string;
    file_type: string;
    file_format: string;
    /**
     * Presente sólo si el fichero está hecho o retocado con IA, y `source` dice quién lo dice:
     * `planvortex` (lo generó el planificador, con su modelo), `user` (lo declaró quien lo subió) o
     * `detected` (el propio fichero lo decía en su C2PA o su XMP de IPTC; fase 39 del servidor).
     * Con esto el modelo puede recordarle al usuario que, si pasa por real, etiquetarlo ante su
     * audiencia es cosa suya (art. 50.4 del AI Act). Las fechas no se proyectan: no le dicen nada.
     */
    ai_generated?: {
        source: string;
        provider?: string;
        model?: string;
        id_ai_plan?: string;
        tool?: string;
        found_in?: string;
    };
}

/**
 * La marca de IA tal como la manda el servidor desde la fase 39. La librería `planvortex` de la
 * que depende este paquete todavía la tipa como en la fase 16 (sólo `provider`, `model`,
 * `generated_at`, obligatorios): al subir la dependencia, sobra.
 */
interface AiMark {
    source?: string;
    provider?: string;
    model?: string;
    id_ai_plan?: string;
    tool?: string;
    found_in?: string;
}

/**
 * El fichero, **sin `public_path`** salvo que se pida a propósito.
 *
 * TRAMPA 8: `public_path` no es un enlace estable, es una URL presignada de R2 que caduca. Sirve
 * para enseñársela al usuario en el momento; no sirve para que el modelo la «recuerde» de una
 * conversación anterior ni para guardarla en un `resource` con `ttlMs` largo.
 */
export function projectUpload(upload: Upload): UploadView {
    const origin = upload.ai_generated as AiMark | undefined;
    return {
        id: upload._id,
        name: upload.name,
        file_type: String(upload.file_type),
        file_format: String(upload.file_format),
        ...(origin === undefined || origin === null ? {} : { ai_generated: projectAiMark(origin) }),
    };
}

/** Sólo lo que trae: un campo vacío le diría al modelo que se miró y no había nada. */
function projectAiMark(origin: AiMark): NonNullable<UploadView["ai_generated"]> {
    //Lo marcado antes de la fase 39 no trae `source`: lo generó el planificador.
    const view: NonNullable<UploadView["ai_generated"]> = { source: origin.source ?? "planvortex" };
    for (const key of ["provider", "model", "id_ai_plan", "tool", "found_in"] as const) {
        const value = origin[key];
        if (typeof value === "string" && value) {
            view[key] = value;
        }
    }
    return view;
}

/** Lo que es un archivo para quien lo lee: basta para decir «trae una foto». */
export type FileKind = "image" | "video" | "audio" | "document";

/**
 * Qué trae un comentario o un mensaje ADEMÁS del texto (una foto, un vídeo, una nota de voz, un
 * documento), por orden. Sin esto, un comentario que es solo una foto, o una reseña con estrellas y
 * una foto, le llega al modelo como una fila vacía, y el modelo concluye que no dice nada.
 *
 * Solo el tipo: el archivo no se abre desde aquí (PlanVortex no lo guarda, lo pide a la red cuando
 * alguien lo abre en el panel), y el enlace de la red caduca o no existe, así que darlo sería darle al
 * modelo algo que no sirve para la llamada siguiente. Un SVG cuenta como documento, igual que en el
 * panel. `files_urls` se lee a mano: el `Comment` y el `Message` de `planvortex` 0.14 no lo tipan.
 */
export function fileKinds(files: unknown): FileKind[] | undefined {
    if (!Array.isArray(files) || files.length === 0) return undefined;
    return files.map((file) => {
        const mime = String((file as { mime_type?: unknown } | null)?.mime_type ?? "").toLowerCase();
        if (mime.startsWith("image/") && mime !== "image/svg+xml") return "image";
        if (mime.startsWith("video/")) return "video";
        if (mime.startsWith("audio/")) return "audio";
        return "document";
    });
}

/**
 * La línea `files` del TEXTO de un comentario o de un mensaje, o nada si no trae ninguno: un
 * `files` vacío en cada fila es contexto pagado para nada (§ trampa 7).
 *
 * Va SOLO en el texto, no en `structuredContent`, a propósito. El esquema de salida de cada
 * herramienta lleva `additionalProperties: false`, y ChatGPT se queda con el esquema que aprobó
 * hasta que revise uno nuevo (OpenAI pide no romperlo mientras tanto): una clave nueva en el
 * resultado podía hacer fallar `list_comments` en el plugin publicado. El texto lo leen los dos
 * modelos, y la línea se explica sola, así que tampoco hizo falta tocar ninguna descripción: el
 * contrato de las herramientas es el mismo que se aprobó.
 */
export function filesNote(files: unknown): { files?: string } {
    const kinds = fileKinds(files);
    return kinds ? { files: `${kinds.join(", ")} (they open in the PlanVortex panel, not here)` } : {};
}

export interface CommentView {
    id: string;
    social_network: string;
    author: string;
    /** El texto va **envuelto** (§ trampa 2). Nunca crudo. */
    text: string;
    rating?: number;
    read: boolean;
    replied: boolean;
    hidden: boolean;
    date: string;
}

export function projectComment(comment: Comment): CommentView {
    return {
        id: comment._id,
        social_network: String(comment.social_network),
        author: comment.author?.name ?? "unknown",
        text: wrapUntrusted(comment.text, {
            source: `${String(comment.social_network)} comment`,
            author: comment.author?.name,
            id: comment._id,
        }),
        ...(comment.rating === undefined ? {} : { rating: comment.rating }),
        read: comment.read,
        replied: comment.replied,
        hidden: comment.hidden,
        date: comment.creation_date,
    };
}

/** La fila de TEXTO de un comentario: su proyección más {@link filesNote}. */
export function commentLine(comment: Comment): CommentView & { files?: string } {
    return { ...projectComment(comment), ...filesNote((comment as { files_urls?: unknown }).files_urls) };
}

export interface ConversationView {
    contact_id: string;
    name: string;
    unread: number;
    last_message_date: string;
}

export function projectConversation(conversation: Conversation): ConversationView {
    return {
        contact_id: conversation.contact._id,
        name: conversation.contact.name ?? "unknown",
        unread: conversation.unread_messages,
        last_message_date: conversation.date,
    };
}

export interface MessageView {
    id: string;
    direction: string;
    /** Envuelto igual que un comentario: un DM lo escribe cualquiera (§ trampa 2). */
    text: string;
    read: boolean;
    date: string;
    message_type: string;
}

export function projectMessage(message: Message): MessageView {
    //`from_contact_id` presente = lo escribió el contacto; ausente = lo escribimos nosotros.
    const incoming = message.from_contact_id !== undefined;
    const contact = messageContact(message);
    return {
        id: message._id,
        direction: incoming ? "incoming" : "outgoing",
        //Lo nuestro no se envuelve: lo escribió el cliente, no un desconocido.
        text: incoming
            ? wrapUntrusted(message.text, {
                  source: "private message",
                  author: contact?.name,
                  id: message._id,
              })
            : (message.text ?? ""),
        read: message.read,
        date: message.creation_date,
        message_type: String(message.message_type),
    };
}

/**
 * La fila de TEXTO de un mensaje: su proyección más {@link filesNote}, con lo que trae en
 * `message_options.files_urls` (una foto o una nota de voz que llegó de la red).
 */
export function messageLine(message: Message): MessageView & { files?: string } {
    const options = (message as { message_options?: { files_urls?: unknown } }).message_options;
    return { ...projectMessage(message), ...filesNote(options?.files_urls) };
}

export interface TopPublicationView {
    id_publication: string;
    social_network: string;
    text: string;
    url?: string;
    metrics: Record<string, number>;
    engagement_base?: string;
}

export function projectTopPublication(top: TopPublication): TopPublicationView {
    return {
        id_publication: top.id_publication,
        social_network: String(top.social_network),
        text: snippet(top.publication?.text),
        ...(top.publication?.url === undefined ? {} : { url: top.publication.url }),
        metrics: compactNumbers(top.metrics),
        ...(top.engagement_base === undefined ? {} : { engagement_base: String(top.engagement_base) }),
    };
}

/**
 * Lo que rindió un grupo de publicaciones, o un plan de IA, a mano: `planvortex` 0.14 no conoce los
 * grupos. Es la fila de `GET /organizations/{id}/publication_groups/results`.
 */
export interface GroupResult {
    type: "group" | "ai_plan";
    _id: string;
    /** El nombre del grupo, o el tema del plan, que puede ser un párrafo entero */
    name: string;
    template?: string;
    week_start?: string;
    social_networks: string[];
    publications: { published: number; measured: number; scheduled: number; failed: number };
    metrics: Record<string, number>;
    engagement_per_publication?: number;
    engagement_vs_average?: number;
    last_publish_date?: string;
    ranked: boolean;
    maturing: boolean;
}

/**
 * El id va sólo en los planes, que se abren con él (`get_ai_plan`): a un grupo se le llama por su
 * nombre en todas las herramientas. Los programados y los fallidos, sólo si los hay.
 */
export function projectGroupResult(result: GroupResult): Record<string, unknown> {
    const { publications } = result;
    return {
        ...(result.type === "ai_plan"
            ? {
                  ai_plan: snippet(result.name),
                  id_ai_plan: result._id,
                  template: result.template,
                  week_start: result.week_start,
              }
            : { group: result.name }),
        networks: result.social_networks.join(", "),
        published_posts: publications.published,
        measured_posts: publications.measured,
        scheduled_posts: publications.scheduled || undefined,
        failed_posts: publications.failed || undefined,
        engagement_per_post: result.engagement_per_publication,
        vs_your_average:
            result.engagement_vs_average === undefined ? undefined : `${result.engagement_vs_average}x`,
        last_post: result.last_publish_date,
        ranked: result.ranked,
        maturing: result.maturing,
        metrics: publications.measured > 0 ? JSON.stringify(compactNumbers(result.metrics)) : undefined,
    };
}

/**
 * Quita las claves que no traen número.
 *
 * TRAMPA 14, y es la razón de que esta función exista en vez de volcar el objeto: **las métricas
 * que faltan no son ceros**. Telegram, Bluesky y Slack no tienen impresiones ni alcance en ninguna
 * parte de su API —y Slack sólo tiene reacciones—; Google Business no publica. Si el hueco se
 * rellena con `0`, el modelo dirá que el post
 * no lo vio nadie, y eso es peor que no decir nada. Es la misma decisión que ya tomó la pantalla de
 * estadísticas del panel.
 */
export function compactNumbers(source: Record<string, unknown> | undefined): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(source ?? {})) {
        if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    }
    return out;
}

/**
 * Un bloque legible de `clave: valor`, que es lo que de verdad lee el modelo.
 *
 * Acepta `object` y no `Record<string, unknown>` porque las vistas de arriba son interfaces, y una
 * interfaz no tiene índice de cadena: pedirlo obligaría a declarar las quince con `[k: string]` y a
 * perder justo la comprobación que las hace útiles.
 */
/**
 * El bloque `conversations` del dashboard, a mano: `planvortex` 0.14 no lo tipa y un servidor anterior
 * no lo manda.
 */
interface DashboardConversations {
    sources: string[];
    received?: number;
    previous_received?: number;
    replied?: number;
    set_aside?: number;
    response_rate?: number;
    previous_response_rate?: number;
    response_time_seconds?: number;
    previous_response_time_seconds?: number;
    reviews?: { count: number; average_rating: number; previous_average_rating?: number };
}

/**
 * Cuánto llegó, cuánto se contestó y cuánto se tardó. Cada hueco se DICE con palabras, porque son
 * respuestas distintas y un modelo que no las ve las rellena con un cero:
 *
 *  - sin `received`, ninguna cuenta tiene bandeja;
 *  - con respuestas y sin mediana, no se sabe cuándo se contestó;
 *  - con una sola fuente, el número es la mitad que el rol puede leer.
 */
export function projectConversations(dashboard: object): Record<string, unknown> | undefined {
    const block = (dashboard as { conversations?: DashboardConversations }).conversations;
    if (!block) return undefined;

    const inbox =
        block.sources.length > 1
            ? "comments, reviews and private messages"
            : `${block.sources[0] === "comments" ? "comments and reviews" : "private messages"} only (the role cannot read the rest)`;
    if (block.received === undefined) {
        return { inbox, conversations: "none of the connected accounts receives them" };
    }
    return {
        inbox,
        received: block.received,
        received_previous_period: block.previous_received,
        answered: block.replied,
        hidden_or_deleted_without_answer: block.set_aside || undefined,
        answer_rate: percentage(block.response_rate),
        answer_rate_previous_period: percentage(block.previous_response_rate),
        median_time_to_first_answer:
            readableTime(block.response_time_seconds) ?? (block.replied ? "not known" : undefined),
        median_time_to_first_answer_previous_period: readableTime(block.previous_response_time_seconds),
        reviews: block.reviews?.count,
        reviews_average_rating: block.reviews?.average_rating,
        reviews_average_rating_previous_period: block.reviews?.previous_average_rating,
    };
}

/** Los dos avisos de comentarios del bloque de salud, que tampoco están en los tipos */
export function commentAlerts(health: object | undefined): Record<string, unknown> {
    const alerts = (health ?? {}) as { unread_comments?: number; unanswered_low_reviews?: number };
    return {
        unread_comments: alerts.unread_comments,
        unanswered_reviews_of_1_or_2_stars: alerts.unanswered_low_reviews,
    };
}

/**
 * En qué organización está lo pendiente, y sólo si alguna no es la que se ha preguntado: los avisos
 * suman las hijas, y `list_comments` y `list_conversations` leen UNA organización.
 */
export function projectPending(dashboard: object, idOrganization: string): Record<string, unknown>[] {
    const rows =
        (
            dashboard as {
                pending_by_organization?: {
                    id_organization: string;
                    name: string;
                    unread_comments?: number;
                    unanswered_low_reviews?: number;
                    unread_messages?: number;
                }[];
            }
        ).pending_by_organization ?? [];
    if (!rows.some((row) => row.id_organization !== idOrganization)) return [];
    return rows.map((row) => ({
        pending_in: row.name,
        id_organization: row.id_organization,
        ...commentAlerts(row),
        unread_messages: row.unread_messages,
    }));
}

function percentage(rate: number | undefined): string | undefined {
    return rate === undefined ? undefined : `${Math.round(rate * 100)}%`;
}

/** «45 min», «15 h 20 min», «2 d 3 h»: dos unidades, que es con lo que se contesta la pregunta */
function readableTime(seconds: number | undefined): string | undefined {
    if (seconds === undefined) return undefined;
    if (seconds < 60) return `${seconds} s`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return joinUnits([hours, "h"], [minutes % 60, "min"]);
    const total = Math.round(minutes / 60);
    return joinUnits([Math.floor(total / 24), "d"], [total % 24, "h"]);
}

function joinUnits(...units: [number, string][]): string {
    return units
        .filter(([value]) => value > 0)
        .map(([value, unit]) => `${value} ${unit}`)
        .join(" ");
}

export function asLines(rows: readonly object[]): string {
    return rows
        .map((row) =>
            Object.entries(row)
                .filter(([, value]) => value !== undefined && value !== "")
                .map(([key, value]) => `${key}: ${formatValue(value)}`)
                .join("\n"),
        )
        .join("\n\n");
}

function formatValue(value: unknown): string {
    if (value === null || value === undefined) return "";
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
}
