/**
 * El catálogo —qué sabe hacer cada red y hasta dónde llega— y el enlace de conexión.
 *
 * Las dos primeras existen por la TRAMPA 13: los límites viven en tres sitios a la vez y no es
 * duplicación. El `resource` es para el usuario que lo adjunta, **estas herramientas son para que
 * el modelo pueda preguntar**, y `limits.ts` es la copia que no se puede saltar. Muchos clientes
 * MCP no leen los resources por su cuenta, así que sin estas dos el modelo se quedaría sin forma de
 * consultar un límite antes de escribir un texto de 3.000 caracteres para X.
 *
 * `create_connect_link` es la TRAMPA 9, y en MCP escuece más que en la librería: conectar Instagram
 * es un OAuth **con una persona delante** pulsando «autorizar» en una pantalla de Meta, y una app
 * con `client_credentials` no puede hacerlo. Pero es literalmente lo primero que el usuario le va a
 * pedir al agente («conéctame la cuenta de Instagram»), y si la herramienta no existe, el modelo da
 * vueltas o —peor— se inventa que lo ha hecho. Así que existe, y lo que devuelve es un enlace de
 * quince minutos para que lo abra una persona. La descripción lo dice en la primera línea.
 *
 * **En modo alojado no se registra.** El enlace sale de un token temporal de conexión, y ese token
 * sólo lo emite una APP (`requireCurrentApp`): con el token de una persona la API contesta 514. En la
 * fase 2 se quedó registrada contestando «hazlo en el panel», y eso es una herramienta que falla
 * SIEMPRE con parámetros válidos, que es exactamente lo que la revisión de Claude rechaza. Lo que
 * evitaba —que el modelo no supiera adónde mandar a la persona— lo dicen ahora las instrucciones,
 * `list_accounts` y los errores de cuenta, cada uno según el modo. Si conectar desde el asistente
 * entra algún día, es con `accounts.connectLinks`, que sí acepta una persona (fase 5 de chatgpt.md).
 */
import * as z from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Context } from "../context.js";
import { toolOk } from "../errors.js";
import { asLines } from "../format/project.js";
import { defineTool } from "./register.js";

const OrganizationArg = z.string().describe("The PlanVortex organization id. Optional.").optional();

export function registerCatalogTools(server: McpServer, ctx: Context): void {
    defineTool(
        server,
        ctx,
        {
            name: "get_social_limits",
            title: "Get per-network limits",
            description:
                "The hard limits of every network: characters, post bytes, title length, number " +
                "of images, video duration and file size. Check these before writing a post — the " +
                "same text is fine on LinkedIn and rejected on X. Each limit is counted in the " +
                "unit given in characters_unit: utf16 (an emoji is 2), graphemes (an emoji is 1; " +
                "Bluesky, Threads) or x_weighted (X: every link counts 23 however long it is, and " +
                "an emoji or a Chinese, Japanese or Korean character counts 2). Bluesky counts " +
                "BOTH 300 graphemes and 3000 bytes, and an emoji is one grapheme but several bytes.",
            inputSchema: z.object({}),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (_args, context) => {
            const limits = await context.pv.catalog.socialLimits();
            //`character_units` / `title_units` (fase 1 de la 61): la versión publicada de
            //`planvortex` aún no los tipa.
            const units = limits as typeof limits & {
                character_units?: Record<string, string>;
                title_units?: Record<string, string>;
            };
            const networks = Object.keys(limits.characters ?? {}).sort();
            const rows = networks.map((network) => ({
                network,
                characters: limits.characters?.[network],
                characters_unit: units.character_units?.[network],
                title_unit: units.title_units?.[network],
                max_post_bytes: limits.max_post_bytes?.[network],
                title_characters: limits.title_characters?.[network],
                total_images: limits.total_images?.[network],
                video_seconds: limits.video_duration_in_seconds?.[network],
                max_file_mb: limits.max_file_size_mb?.[network],
                comment_characters: limits.comment_characters?.[network],
            }));
            return toolOk(
                `${asLines(rows)}\n\ntitle_characters 0 means the network has no title field at all.`,
            );
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "get_social_capabilities",
            title: "Get per-network capabilities",
            description:
                "What each network can actually do — publish, private messages, comments, " +
                "products, webhooks — plus the comment moderation matrix: whether a reply, a hide " +
                "or a delete is possible there. Not every network does everything: WhatsApp has " +
                "no wall, Google Business does not publish at all, LinkedIn cannot hide a " +
                "comment, and Slack and Pinterest publish but have no comments to read. Two " +
                "columns are about publishing: destinations means every post needs a place inside " +
                "the account (Pinterest's board, see list_destinations), and link means the post " +
                "carries a destination URL of its own. visibility, interactions and " +
                "commercial_content are settings a post can carry (TikTok asks the user for all " +
                "three; YouTube has visibility and made_for_kids), and publish_settings means " +
                "create_publication reads what each account allows before posting. statistics " +
                "says whether PlanVortex reads any metric of that network (all of them but " +
                "WhatsApp), so do not offer get_account_metrics on an account whose network has none. " +
                "message_files and reply_files say which files send_message and reply_to_comment " +
                "can carry on that network, and how heavy. " +
                "Check here before promising the user something.",
            inputSchema: z.object({}),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (_args, context) => {
            const [capabilities, actions, attachments] = await Promise.all([
                context.pv.catalog.socialCapabilities(),
                context.pv.catalog.socialCommentActions(),
                readReplyAttachments(context),
            ]);
            const rows = Object.keys(capabilities)
                .sort()
                .map((network) => {
                    const capability = capabilities[network];
                    const matrix = actions[network];
                    return {
                        network,
                        publications: capability?.publications,
                        messages: capability?.messages,
                        comments: capability?.comments,
                        products: capability?.products,
                        destinations: capability?.destinations,
                        link: capability?.link,
                        //La librería de esta versión aún no las tipa; el servidor sí las manda
                        visibility: (capability as unknown as Record<string, boolean> | undefined)
                            ?.visibility,
                        interactions: (capability as unknown as Record<string, boolean> | undefined)
                            ?.interactions,
                        commercial_content: (capability as unknown as Record<string, boolean> | undefined)
                            ?.commercial_content,
                        made_for_kids: (capability as unknown as Record<string, boolean> | undefined)
                            ?.made_for_kids,
                        publish_settings: (capability as unknown as Record<string, boolean> | undefined)
                            ?.publish_settings,
                        statistics: (capability as unknown as Record<string, boolean> | undefined)
                            ?.statistics,
                        comment_reply: matrix?.reply,
                        comment_hide: matrix?.hide,
                        comment_delete_own: matrix?.delete_own,
                        comment_delete_others: matrix?.delete_others,
                        ...(attachments
                            ? {
                                  message_files: capability?.messages
                                      ? describeFiles(attachments[network]?.messages)
                                      : undefined,
                                  reply_files: matrix?.reply
                                      ? describeFiles(attachments[network]?.comments)
                                      : undefined,
                              }
                            : {}),
                    };
                });
            const filesNote = attachments
                ? "\n\nFiles go by an upload id from upload_media, so only images and videos: a PDF " +
                  "can be sent by private message from the PlanVortex panel."
                : "";
            return toolOk(
                `${asLines(rows)}\n\nThis MCP server never deletes anything, so the delete columns ` +
                    `describe what the network allows, not what these tools do.${filesNote}`,
            );
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "create_connect_link",
            title: "Create an account connection link",
            description:
                "Connecting a social account CANNOT be done by you: it is an OAuth flow with a " +
                "person clicking 'authorize' on the network's own screen. This tool returns a " +
                "single-use link that expires in fifteen minutes — give it to the user and ask " +
                "them to open it in their browser. Do not claim an account is connected until " +
                "list_accounts shows it.",
            inputSchema: z.object({
                social_network: z
                    .string()
                    .describe(
                        "The network to connect. It travels inside the token, so the link only " +
                            "works for this one.",
                    )
                    .optional(),
                id_organization: OrganizationArg,
            }),
            outputSchema: z.object({ url: z.string(), expires_at: z.string() }),
            //Aditiva y privada: un enlace de un solo uso que caduca solo y no envía nada a nadie.
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
            modes: ["stdio", "http"],
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const token = await context.pv.organizations.createConnectToken(idOrganization, {
                ...(args.social_network === undefined ? {} : { social_network: args.social_network }),
            });
            return toolOk(
                `Give this link to the user and ask them to open it in a browser. It works once ` +
                    `and expires at ${token.expires_at}:\n\n${token.url}\n\n` +
                    "You cannot open it yourself, and the account will not appear until a person " +
                    "finishes the authorization on the network's site.",
                { url: token.url, expires_at: token.expires_at },
            );
        },
    );
}

/** Lo que una red admite en un sitio, tal como lo publica `GET /social_reply_attachments`. */
interface AttachmentsView {
    types: { kind: string; mime_types: string[]; max_size_mb: number }[];
    text_with_file: boolean;
    caption_characters: number;
    text_required: boolean;
}

/**
 * Qué archivos admite cada red al contestar (fase 44 del servidor). Va por `request` porque la
 * librería de la que depende este servidor aún no tiene `catalog.socialReplyAttachments()`; al
 * subirla, cambiarlo por el método. Un servidor sin la ruta (anterior a diciembre de 2026) no es un
 * fallo de la herramienta: las dos columnas se quedan fuera.
 */
async function readReplyAttachments(
    context: Context,
): Promise<Record<string, { messages?: AttachmentsView; comments?: AttachmentsView }> | undefined> {
    try {
        const response = await context.pv.request<
            Record<string, { messages?: AttachmentsView; comments?: AttachmentsView }>
        >({ method: "GET", path: "/social_reply_attachments" });
        return response.data;
    } catch {
        return undefined;
    }
}

/**
 * Una línea por sitio: los tipos que el asistente PUEDE mandar (imagen y vídeo, que son los que
 * guarda la biblioteca; el PDF solo se sube en la llamada) con su peso, y lo que pasa con el texto.
 */
function describeFiles(view: AttachmentsView | undefined): string {
    const kinds = (view?.types ?? []).filter((type) => type.kind === "image" || type.kind === "video");
    if (!view || !kinds.length) {
        return "none";
    }
    //Una clase repetida lleva sus formatos: X admite la imagen JPEG/PNG hasta 5 MB y el GIF hasta 15,
    //y «image up to 5 MB, image up to 15 MB» no dice cuál es cuál.
    const repeated = (kind: string) => kinds.filter((type) => type.kind === kind).length > 1;
    const list = kinds
        .map((type) => {
            const formats = repeated(type.kind)
                ? ` (${type.mime_types.map((mime) => mime.split("/")[1] ?? mime).join(", ")})`
                : "";
            return `${type.kind}${formats} up to ${type.max_size_mb} MB`;
        })
        .join(", ");
    const text = view.text_required
        ? "text required"
        : view.text_with_file
          ? `optional caption up to ${view.caption_characters}`
          : "text goes first as a message of its own";
    return `${list} (${text})`;
}
