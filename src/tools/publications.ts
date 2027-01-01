/**
 * Publicar: seis herramientas, y lo caro no son las llamadas sino lo que las rodea —la validación
 * previa contra los límites (§ trampa 13) y la caché anti-duplicado (§ trampa 4)—.
 *
 * No hay `delete_publication` y no es un olvido: **decisión 6 del roadmap**. Borrar no existe en
 * este servidor, y el motivo es la trampa 2 — este servidor lee texto escrito por desconocidos con
 * una herramienta de publicar cargada en la misma conversación. Si el peor caso posible de un
 * comentario malicioso es «publica algo que el usuario ve y borra», es una molestia; si es «borra
 * 4.000 contactos», es un incidente.
 */
import * as z from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Publication, PublicationInput } from "planvortex";
import type { Context } from "../context.js";
import { toolOk, ToolInputError } from "../errors.js";
import {
    asLines,
    clampLimit,
    paginationNote,
    projectPublication,
    projectPublicationDetail,
    publicationGroupLine,
} from "../format/project.js";
import { fingerprint } from "../dedupe.js";
import { findGroup } from "../groups.js";
import { knownNetworks, validateNetworkFields, validatePublication } from "../limits.js";
import { publishSettingsProblems, readPublishSettings } from "../publishSettings.js";
import { defineTool } from "./register.js";

const OrganizationArg = z.string().describe("The PlanVortex organization id. Optional.").optional();

const PublicationView = z.object({
    id: z.string(),
    social_network: z.string(),
    state: z.string(),
    publication_type: z.string(),
    publish_date: z.string().optional(),
    text: z.string(),
    id_account: z.string(),
    errors: z.number(),
    url: z.string().optional(),
});

/**
 * EL REEL QUE TARDA. Instagram procesa un vídeo antes de dejar publicarlo, y si Meta tarda más de
 * los ~30 s que espera la petición, la publicación vuelve en `publishing` con `pending_publish` y
 * el servidor la termina solo, preguntando una vez por minuto durante 10 minutos como mucho. El
 * reflejo de un modelo ante un «publishing» que no avanza es reintentar o crearla otra vez, y las
 * dos cosas publican el vídeo dos veces: esto es lo que se lo impide.
 *
 * `planvortex` 0.14 todavía no tipa el campo, pero llega en la respuesta igual. Cuando la
 * dependencia suba a la versión que lo tipa, esto pasa a ser `publication.pending_publish`.
 */
type PendingPublish = { next_check?: string; deadline?: string };

function pendingPublish(publication: Publication): PendingPublish | undefined {
    return (publication as Publication & { pending_publish?: PendingPublish }).pending_publish;
}

/** El párrafo que dice «espera», o nada si la publicación no está esperando a la red */
function stillProcessingNote(publication: Publication): string {
    const pending = pendingPublish(publication);
    if (publication.state !== "publishing" || !pending) {
        return "";
    }
    return (
        "\n\nThe network is STILL PROCESSING this video, and PlanVortex will publish it by itself: " +
        `it checks again about once a minute${pending.deadline ? `, until ${pending.deadline} at the latest` : ""}. ` +
        "This is not a failure. Do NOT retry it and do NOT create it again: either would publish " +
        `the video twice. Check it with get_publication${pending.next_check ? ` after ${pending.next_check}` : ""}.`
    );
}

/**
 * LAS DOS ETIQUETAS: el grupo, para medir varias publicaciones juntas, y si el texto lo escribió una
 * IA. PlanVortex no deduce lo segundo de que la petición venga de un asistente —a un asistente se le
 * puede dictar un texto entero—, y quien lo sabe es el modelo que llama: por eso se le pregunta a él.
 *
 * El grupo se pide por NOMBRE y no por id: el servidor lo crea si no existe, y varias llamadas a la
 * vez con el mismo nombre acaban en uno solo. Así no hace falta una herramienta para crearlos.
 */
interface Labels {
    group?: string | undefined;
    written_with_assistant?: boolean | undefined;
}

/** El trozo de cuerpo de las dos etiquetas. Un grupo vacío es `null`, que la saca del que tuviera. */
function labelsBody(labels: Labels): Record<string, unknown> {
    const name = labels.group?.trim();
    return {
        ...(name === undefined ? {} : { group: name === "" ? null : { name } }),
        ...(labels.written_with_assistant === undefined
            ? {}
            : { written_with_assistant: labels.written_with_assistant }),
    };
}

/** La lista de siempre, más el filtro que `publications.list` de `planvortex` 0.14 descartaría */
async function listGroup(
    context: Context,
    idOrganization: string,
    name: string,
    filters: Record<string, string | number | string[]>,
): Promise<{ data: Publication[]; total: number }> {
    const group = await findGroup(context, idOrganization, name);
    const response = await context.pv.request<{ publications: Publication[]; total: number }>({
        method: "GET",
        path: `/organizations/${idOrganization}/publish`,
        query: { ...filters, group: [group._id] },
    });
    return { data: response.data.publications, total: response.data.total };
}

/** Los argumentos de `update_publication` que no tocan lo que se publica */
const NOT_CONTENT = new Set(["id_publication", "id_organization", "group", "written_with_assistant"]);

function changesContent(args: Record<string, unknown>): boolean {
    return Object.entries(args).some(([name, value]) => value !== undefined && !NOT_CONTENT.has(name));
}

/** La fila de una publicación en el texto del resultado: la proyección más su grupo */
function publicationLine(publication: Publication): object {
    return { ...projectPublication(publication), ...publicationGroupLine(publication) };
}

const DestinationView = z.object({
    id: z.string(),
    name: z.string(),
    privacy: z.string().optional(),
    sections: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
});

export function registerPublicationTools(server: McpServer, ctx: Context): void {
    defineTool(
        server,
        ctx,
        {
            name: "list_publications",
            title: "List publications",
            description:
                "Posts of an organization, newest first, as a short projection: id, network, " +
                "state, date and the first words of the text. States are draft, ready (scheduled), " +
                "publishing, sended (published) and withErrors. A post that belongs to a group says " +
                "which. Use get_publication for the full record of one, including why it failed.",
            inputSchema: z.object({
                id_organization: OrganizationArg,
                state: z
                    .array(z.enum(["draft", "ready", "publishing", "sended", "withErrors"]))
                    .describe("Filter by state. 'ready' is what a user calls 'scheduled'.")
                    .optional(),
                social_network: z.array(z.string()).optional(),
                from_date: z.string().describe("ISO 8601 date, inclusive.").optional(),
                to_date: z.string().describe("ISO 8601 date, inclusive.").optional(),
                search: z.string().describe("Free text search over the post text.").optional(),
                group: z
                    .string()
                    .describe(
                        "Only the posts of the group with this name: the one they were given in " +
                            "create_publication or update_publication.",
                    )
                    .optional(),
                limit: z.number().int().min(1).max(50).optional(),
                offset: z.number().int().min(0).optional(),
            }),
            outputSchema: z.object({ publications: z.array(PublicationView), total: z.number() }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const filters = {
                limit: clampLimit(args.limit),
                ...(args.offset === undefined ? {} : { offset: args.offset }),
                ...(args.state === undefined ? {} : { state: args.state }),
                ...(args.social_network === undefined ? {} : { social_network: args.social_network }),
                ...(args.from_date === undefined ? {} : { from_date: args.from_date }),
                ...(args.to_date === undefined ? {} : { to_date: args.to_date }),
                ...(args.search === undefined ? {} : { search: args.search }),
            };
            const page = args.group?.trim()
                ? await listGroup(context, idOrganization, args.group, filters)
                : await context.pv.publications.list(idOrganization, filters);
            const publications = page.data.map(projectPublication);
            const note = paginationNote(publications.length, page.total, args.offset ?? 0);
            return toolOk(`${asLines(page.data.map(publicationLine))}\n\n${note}`.trim(), {
                publications,
                total: page.total,
            });
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "get_publication",
            title: "Get one publication",
            description:
                "The full record of one post, including publication_errors — the list of reasons " +
                "it did not go out. This is the tool to call when the user asks why a post failed.",
            inputSchema: z.object({
                id_publication: z.string(),
                id_organization: OrganizationArg,
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const publication = await context.pv.publications.get(idOrganization, args.id_publication);
            const detail = projectPublicationDetail(publication);
            return toolOk(`${asLines([detail])}${stillProcessingNote(publication)}`);
        },
    );

    //PINTEREST, y el motivo de que esta herramienta exista: elegir la cuenta no elige dónde sale el
    //pin. Sin una forma de leer los tableros, el modelo sólo puede inventarse un id o mandar el
    //nombre, y los dos acaban en un 987 guardado sin error: la publicación «se crea» y no sale.
    defineTool(
        server,
        ctx,
        {
            name: "list_destinations",
            title: "List where a post can go inside an account",
            description:
                "The places INSIDE a connected account a post can be sent to: on Pinterest, the " +
                "boards. Every Pinterest post needs one of these ids as destination_id in " +
                "create_publication. Most networks have none — the account itself is where the " +
                "post goes — and there this answers that it does not apply. Pass id_destination " +
                "to get one board's sections. A SECRET board is seen by nobody else, so say so " +
                "if the user picks one. Set refresh only for a board created a moment ago.",
            inputSchema: z.object({
                id_account: z.string().describe("A connected account, from list_accounts."),
                id_destination: z
                    .string()
                    .describe("Optional: one board's id, to read its sections.")
                    .optional(),
                refresh: z.boolean().describe("Skip the short cache. Rarely needed.").optional(),
                id_organization: OrganizationArg,
            }),
            outputSchema: z.object({ destinations: z.array(DestinationView) }),
            annotations: { readOnlyHint: true, openWorldHint: true },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const options = args.refresh === undefined ? {} : { refresh: args.refresh };
            const found =
                args.id_destination === undefined
                    ? await context.pv.accounts.destinations(idOrganization, args.id_account, options)
                    : [
                          await context.pv.accounts.destination(
                              idOrganization,
                              args.id_account,
                              args.id_destination,
                              options,
                          ),
                      ];
            const destinations = found.map((destination) => ({
                id: destination.id,
                name: destination.name,
                ...(destination.privacy === undefined ? {} : { privacy: destination.privacy }),
                ...(destination.sections === undefined
                    ? {}
                    : {
                          sections: destination.sections.map((section) => ({
                              id: section.id,
                              name: section.name,
                          })),
                      }),
            }));
            const note =
                destinations.length === 0
                    ? "This account has no boards yet. A board has to be created on Pinterest itself; " +
                      "this server cannot create one."
                    : "Pass the id (not the name) as destination_id in create_publication.";
            return toolOk(`${asLines(destinations)}\n\n${note}`.trim(), { destinations });
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "create_publication",
            title: "Create or schedule a post",
            description:
                "Publish now or schedule a post on ONE connected account. Pass state 'ready' with " +
                "a future publish_date to schedule, or 'draft' to leave it for a person to review. " +
                "Media has to be uploaded first with upload_media; pass the returned ids in files. " +
                "The text is validated against the network's limits before anything is sent. " +
                "On Pinterest a pin needs things no other network asks for: a board " +
                "(destination_id, from list_destinations), at least one image or video — a pin is " +
                "never text alone — and, if it should lead somewhere, the URL in link. " +
                "On TikTok the user has to choose who can see the post (visibility), whether people " +
                "can comment, Duet or Stitch (interactions) and whether it is commercial content; " +
                "nothing may be preselected. Call this without them and the answer lists what that " +
                "account allows, so you can ask. On YouTube, ask whether the video is made for kids. " +
                "An Instagram video can come back in state publishing while the network processes " +
                "it: that is not a failure, PlanVortex finishes it by itself within minutes, and " +
                "creating it again would publish it twice. " +
                "When you prepare several posts together, suggest a group name to the user and pass " +
                "the same one in group on every call, so that they can be found and compared later as " +
                "a set. " +
                "Always show the user what you are about to publish and let them confirm it: this " +
                "posts publicly under their brand.",
            inputSchema: z.object({
                id_account: z
                    .string()
                    .describe("The connected account to publish on. One post, one account."),
                social_network: z
                    .string()
                    .describe("The account's network: instagram, facebook, linkedin, telegram…"),
                text: z.string().describe("The post body.").optional(),
                title: z
                    .string()
                    .describe(
                        "Only on networks with a title field: YouTube, and the pin's title on Pinterest.",
                    )
                    .optional(),
                files: z.array(z.string()).describe("Upload ids from upload_media.").optional(),
                destination_id: z
                    .string()
                    .describe(
                        "REQUIRED on Pinterest: the board the pin goes to, an id from " +
                            "list_destinations (never the board's name). Other networks have no " +
                            "destinations; leave it out there.",
                    )
                    .optional(),
                destination_section_id: z
                    .string()
                    .describe("Pinterest only, optional: a section of that board, from list_destinations.")
                    .optional(),
                link: z
                    .string()
                    .describe(
                        "Pinterest only: where the pin takes whoever clicks it. It goes here, not in " +
                            "the text: inside the text it is visible and cannot be clicked.",
                    )
                    .optional(),
                visibility: z
                    .enum(["public", "unlisted", "friends", "followers", "private"])
                    .describe(
                        "Who can see the post, on YouTube (public, unlisted, private) and TikTok (public, " +
                            "friends, followers, private). REQUIRED on TikTok and always the user's " +
                            "choice: TikTok forbids a default, and which values an account allows " +
                            "depends on the account. Other networks have no such setting; leave it out.",
                    )
                    .optional(),
                interactions: z
                    .object({
                        comments: z.boolean().optional(),
                        duet: z.boolean().optional(),
                        stitch: z.boolean().optional(),
                    })
                    .describe(
                        "TikTok only, REQUIRED there: whether people can comment, and on a video Duet and " +
                            "Stitch with it. Each is false unless the user says yes.",
                    )
                    .optional(),
                commercial_content: z
                    .object({
                        your_brand: z.boolean().optional(),
                        branded_content: z.boolean().optional(),
                    })
                    .describe(
                        "TikTok only: whether the post promotes the user's own brand (labeled Promotional " +
                            "content) and/or is a paid partnership with a third party (labeled Paid " +
                            "partnership; cannot be private). Leave it out if it is neither.",
                    )
                    .optional(),
                made_for_kids: z
                    .boolean()
                    .describe(
                        "YouTube only: whether the video is made for kids (COPPA). The law makes it the " +
                            "channel owner's call: ask if it is not obvious. Leave it out elsewhere.",
                    )
                    .optional(),
                publish_date: z.string().describe("ISO 8601. Leave empty to publish immediately.").optional(),
                state: z
                    .enum(["draft", "ready"])
                    .describe(
                        "'ready' publishes or schedules it; 'draft' just saves it. A post with " +
                            "problems is stored as 'withErrors' either way, and does not go out.",
                    )
                    .default("ready"),
                publication_type: z.enum(["profile", "page", "group", "reels", "stories"]).default("profile"),
                group: z
                    .string()
                    .describe(
                        "Optional: the name of a set of posts that go together, such as 'January " +
                            "launch'. Up to 80 characters. The first post with a name creates the " +
                            "group; the rest join it by sending the same name. Nobody outside " +
                            "PlanVortex sees it. It is not a Facebook group.",
                    )
                    .optional(),
                written_with_assistant: z
                    .boolean()
                    .describe(
                        "true if YOU wrote the text. Leave it out if the user wrote or dictated it, or if " +
                            "you only corrected it. It lets the user compare the posts an AI wrote with " +
                            "the rest; it is not sent to the network and adds no label there.",
                    )
                    .optional(),
                id_organization: OrganizationArg,
            }),
            outputSchema: z.object({ publication: PublicationView, already_existed: z.boolean() }),
            //Destructiva: publicar es un envío público que no se puede deshacer, y sin publish_date
            //sale en el acto.
            annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);

            //TRAMPA 13: la validación previa es la única de las tres copias de los límites que no
            //se puede saltar. Un error nuestro es inmediato y dice qué cambiar; un 907 del
            //servidor es un viaje de ida y vuelta para decir lo mismo peor.
            const limits = await context.pv.catalog.socialLimits();
            const networks = knownNetworks(limits);
            if (networks.length > 0 && !networks.includes(args.social_network)) {
                throw new ToolInputError(
                    `"${args.social_network}" is not a PlanVortex network. Known networks: ` +
                        `${networks.join(", ")}. Call list_accounts to see which ones are connected.`,
                );
            }
            const problems = validatePublication(limits, {
                social_network: args.social_network,
                text: args.text,
                title: args.title,
                files: args.files,
            });
            const capabilities = await context.pv.catalog.socialCapabilities();
            problems.push(
                ...validateNetworkFields(capabilities, {
                    social_network: args.social_network,
                    destination: args.destination_id,
                    link: args.link,
                    visibility: args.visibility,
                    interactions: args.interactions,
                    commercial_content: args.commercial_content,
                    made_for_kids: args.made_for_kids,
                    creating: true,
                }),
            );
            //TIKTOK (ver publishSettings.ts): lo que admite ESA cuenta se lee de la red, y si falta
            //una elección de la persona, la respuesta trae todo lo necesario para preguntársela.
            const capability = capabilities[args.social_network] as unknown as
                Record<string, boolean> | undefined;
            if (problems.length === 0 && capability?.publish_settings) {
                const settings = await readPublishSettings(context, idOrganization, args.id_account);
                problems.push(
                    ...publishSettingsProblems(settings, {
                        visibility: args.visibility,
                        interactions: args.interactions,
                        commercial_content: args.commercial_content,
                        scheduled_later: !!args.publish_date && Date.parse(args.publish_date) > Date.now(),
                        creating: true,
                    }),
                );
            }
            if (problems.length > 0) {
                throw new ToolInputError(
                    `This post cannot be published as it is:\n${problems
                        .map((problem) => `- ${problem.message}`)
                        .join("\n")}`,
                );
            }

            if (args.publish_date && Number.isNaN(Date.parse(args.publish_date))) {
                throw new ToolInputError(
                    `publish_date is not a valid ISO 8601 date: "${args.publish_date}".`,
                );
            }

            const body: PublicationInput = {
                social_network: args.social_network,
                state: args.state,
                publication_type: args.publication_type,
                ...(args.text === undefined ? {} : { text: args.text }),
                ...(args.title === undefined ? {} : { title: args.title }),
                ...(args.files === undefined ? {} : { files: args.files }),
                ...(args.destination_id === undefined
                    ? {}
                    : {
                          destination: {
                              id: args.destination_id,
                              ...(args.destination_section_id === undefined
                                  ? {}
                                  : { section_id: args.destination_section_id }),
                          },
                      }),
                ...(args.link === undefined ? {} : { link: args.link }),
                ...(args.visibility === undefined ? {} : { visibility: args.visibility }),
                ...(args.interactions === undefined ? {} : { interactions: args.interactions }),
                ...(args.commercial_content === undefined
                    ? {}
                    : { commercial_content: args.commercial_content }),
                ...(args.made_for_kids === undefined ? {} : { made_for_kids: args.made_for_kids }),
                ...(args.publish_date === undefined ? {} : { publish_date: args.publish_date }),
                ...labelsBody({
                    group: args.group?.trim() || undefined,
                    written_with_assistant: args.written_with_assistant,
                }),
            } as PublicationInput;

            //TRAMPA 4: si el cliente MCP se cansó de esperar, el modelo vuelve a llamar. Sin esto,
            //eso son dos publicaciones idénticas en Instagram y la API no tiene clave de
            //idempotencia que lo impida.
            const key = fingerprint("create_publication", [
                idOrganization,
                args.id_account,
                args.text,
                args.publish_date,
            ]);
            const [publication, alreadyExisted] = await context.dedupe.run(key, () =>
                context.pv.publications.create(idOrganization, args.id_account, body),
            );

            const view = projectPublication(publication);
            const preface = alreadyExisted
                ? "This post already existed: an identical one was created moments ago, so nothing " +
                  "was published twice. Here it is.\n\n"
                : "";
            //Una publicación puede CREARSE bien y no salir: el servidor la guarda en `withErrors`
            //con el motivo dentro, y eso llega como respuesta correcta, no como excepción. Sin
            //esto el modelo leía `state: withErrors, errors: 2` y tenía que ir a `get_publication`
            //a preguntar por qué, o —peor— daba el post por publicado. Lo vio la capa 3 al crear
            //un borrador de YouTube sin título ni vídeo. Ni siquiera `draft` gana a esto: una
            //publicación con problemas se guarda en `withErrors` aunque se pidiera borrador.
            const details = publication.publication_errors ?? [];
            const why =
                details.length === 0
                    ? ""
                    : `\n\nIt was SAVED but it will NOT go out as it is:\n` +
                      details.map((detail) => `- [${detail.code}] ${detail.message}`).join("\n") +
                      `\n\nFix it with update_publication; nothing has been sent to the network.`;
            const line = asLines([publicationLine(publication)]);
            return toolOk(`${preface}${line}${why}${stillProcessingNote(publication)}`, {
                publication: view,
                already_existed: alreadyExisted,
            });
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "update_publication",
            title: "Update a pending post",
            description:
                "Change the text, media or scheduled date of a post that has NOT gone out yet " +
                "(state draft or ready). A published post cannot be edited through PlanVortex; if " +
                "you try, the error will say so. The exceptions are group and written_with_assistant: " +
                "passed on their own, they work on a post in any state, published included, and " +
                "nothing is sent to the network. Use that to put posts that are already out in a " +
                "group. A Pinterest pin saved without a board (error 987) " +
                "is fixed here by passing destination_id. On TikTok and YouTube the visibility and " +
                "the other settings the user chose can be changed here too.",
            inputSchema: z.object({
                id_publication: z.string(),
                text: z.string().optional(),
                title: z.string().optional(),
                files: z.array(z.string()).optional(),
                destination_id: z
                    .string()
                    .describe("Pinterest: the board, an id from list_destinations.")
                    .optional(),
                link: z.string().describe("Pinterest: the pin's destination URL.").optional(),
                visibility: z
                    .enum(["public", "unlisted", "friends", "followers", "private"])
                    .describe("YouTube and TikTok only: who can see the post. On TikTok, the user's choice.")
                    .optional(),
                interactions: z
                    .object({
                        comments: z.boolean().optional(),
                        duet: z.boolean().optional(),
                        stitch: z.boolean().optional(),
                    })
                    .describe("TikTok only: comments, duet, stitch, each true or false.")
                    .optional(),
                commercial_content: z
                    .object({
                        your_brand: z.boolean().optional(),
                        branded_content: z.boolean().optional(),
                    })
                    .describe(
                        "TikTok only: your_brand and/or branded_content (a paid partnership cannot be private).",
                    )
                    .optional(),
                made_for_kids: z
                    .boolean()
                    .describe("YouTube only: whether the video is made for kids (COPPA).")
                    .optional(),
                publish_date: z.string().describe("ISO 8601.").optional(),
                state: z.enum(["draft", "ready"]).optional(),
                group: z
                    .string()
                    .describe(
                        "The name of the set of posts it goes with. It is created if there is none " +
                            "with that name. An empty string takes the post out of its group.",
                    )
                    .optional(),
                written_with_assistant: z
                    .boolean()
                    .describe(
                        "true if YOU wrote the text it has now, false to take that back when the user " +
                            "wrote it. It cannot be taken back on a post from the PlanVortex AI planner.",
                    )
                    .optional(),
                id_organization: OrganizationArg,
            }),
            outputSchema: z.object({ publication: PublicationView }),
            //Destructiva: sobrescribe el texto y los ficheros, y una fecha adelantada la publica.
            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: true,
            },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const labels = labelsBody(args);
            const hasLabels = Object.keys(labels).length > 0;
            //Las etiquetas SOLAS valen en cualquier estado y el servidor ni la publica ni la vuelve a
            //validar. Con cualquier otro campo es una edición normal, y vuelven a mandar los estados.
            if (hasLabels && !changesContent(args)) {
                const labelled = await context.pv.publications.update(
                    idOrganization,
                    args.id_publication,
                    labels as Partial<PublicationInput>,
                );
                return toolOk(asLines([publicationLine(labelled)]), {
                    publication: projectPublication(labelled),
                });
            }
            const current = await context.pv.publications.get(idOrganization, args.id_publication);
            if (current.state === "sended") {
                throw new ToolInputError(
                    "This post is already published and cannot be edited. Create a new post instead." +
                        (hasLabels
                            ? " Its group and written_with_assistant CAN still change: call this again " +
                              "with only those."
                            : ""),
                );
            }
            //`publishing` NO es «ya salió»: crear otra aquí era el consejo que publicaba dos veces
            //el reel que Instagram aún estaba procesando.
            if (current.state === "publishing") {
                throw new ToolInputError(
                    pendingPublish(current)
                        ? "This post cannot be edited right now: the network is still processing its " +
                              "video, and PlanVortex will publish it by itself within a few minutes. Do " +
                              "NOT create a new post and do NOT retry it: either would publish the video " +
                              "twice. Check it with get_publication; if it ends in withErrors, it can be " +
                              "edited then."
                        : "This post is being published right now and cannot be edited. Do NOT create " +
                              "a new post: it may already be on its way. Check it with get_publication " +
                              "in a minute.",
                );
            }
            const settingsChanged =
                args.visibility !== undefined ||
                args.interactions !== undefined ||
                args.commercial_content !== undefined ||
                args.made_for_kids !== undefined;
            if (args.destination_id !== undefined || args.link !== undefined || settingsChanged) {
                const capabilities = await context.pv.catalog.socialCapabilities();
                const network = String(current.social_network);
                const problems = validateNetworkFields(capabilities, {
                    social_network: network,
                    destination: args.destination_id,
                    link: args.link,
                    visibility: args.visibility,
                    interactions: args.interactions,
                    commercial_content: args.commercial_content,
                    made_for_kids: args.made_for_kids,
                    creating: false,
                });
                //Una visibilidad nueva en TikTok se mira contra lo que admite la cuenta AHORA
                const capability = capabilities[network] as unknown as Record<string, boolean> | undefined;
                const idAccount =
                    typeof current.id_account === "string"
                        ? current.id_account
                        : (current.id_account as { _id?: string } | undefined)?._id;
                if (
                    problems.length === 0 &&
                    args.visibility !== undefined &&
                    capability?.publish_settings &&
                    idAccount
                ) {
                    const settings = await readPublishSettings(context, idOrganization, idAccount);
                    problems.push(
                        ...publishSettingsProblems(settings, {
                            visibility: args.visibility,
                            scheduled_later: true,
                            creating: false,
                        }),
                    );
                }
                if (problems.length > 0) {
                    throw new ToolInputError(
                        `This edit cannot be saved:\n${problems
                            .map((problem) => `- ${problem.message}`)
                            .join("\n")}`,
                    );
                }
            }
            if (args.text !== undefined) {
                const limits = await context.pv.catalog.socialLimits();
                const problems = validatePublication(limits, {
                    social_network: String(current.social_network),
                    text: args.text,
                    title: args.title ?? current.title,
                    files: args.files,
                });
                if (problems.length > 0) {
                    throw new ToolInputError(
                        `This edit cannot be saved:\n${problems
                            .map((problem) => `- ${problem.message}`)
                            .join("\n")}`,
                    );
                }
            }
            const publication = await context.pv.publications.update(idOrganization, args.id_publication, {
                ...(args.text === undefined ? {} : { text: args.text }),
                ...(args.title === undefined ? {} : { title: args.title }),
                ...(args.files === undefined ? {} : { files: args.files }),
                ...(args.destination_id === undefined ? {} : { destination: { id: args.destination_id } }),
                ...(args.link === undefined ? {} : { link: args.link }),
                ...(args.visibility === undefined ? {} : { visibility: args.visibility }),
                ...(args.interactions === undefined ? {} : { interactions: args.interactions }),
                ...(args.commercial_content === undefined
                    ? {}
                    : { commercial_content: args.commercial_content }),
                ...(args.made_for_kids === undefined ? {} : { made_for_kids: args.made_for_kids }),
                ...(args.publish_date === undefined ? {} : { publish_date: args.publish_date }),
                ...(args.state === undefined ? {} : { state: args.state }),
                ...labels,
            } as Partial<PublicationInput>);
            return toolOk(asLines([publicationLine(publication)]), {
                publication: projectPublication(publication),
            });
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "retry_publication",
            title: "Retry a failed post",
            description:
                "Ask PlanVortex to try a failed post again (state withErrors only: a post in state " +
                "publishing has not failed, it is still on its way). Read get_publication first: if " +
                "it failed because the text is too long or the account is disconnected, retrying " +
                "changes nothing until that is fixed. On Instagram, error 999 (the network ran out " +
                "of time) is worth retrying; 998 (it rejected the file) is not, until the file changes.",
            inputSchema: z.object({
                id_publication: z.string(),
                id_organization: OrganizationArg,
            }),
            outputSchema: z.object({ publication: PublicationView, max_retries: z.number() }),
            //Destructiva: vuelve a publicar.
            annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: true,
            },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const result = await context.pv.publications.retry(idOrganization, args.id_publication);
            const view = projectPublication(result.publication);
            return toolOk(
                `${asLines([view])}${stillProcessingNote(result.publication)}\n\nretries allowed: ${result.max_retries}`,
                {
                    publication: view,
                    max_retries: result.max_retries,
                },
            );
        },
    );
}
