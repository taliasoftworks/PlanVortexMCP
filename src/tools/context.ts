/**
 * Las cuatro herramientas de contexto: dónde estoy, con qué cuentas, cuánto plan me queda y qué
 * tengo hoy. Todas de lectura.
 *
 * `list_organizations` es la que desatasca la trampa 1, y por eso va la primera del catálogo: es la
 * herramienta a la que el modelo tiene que llegar solo cuando otra le dice que faltaba el id.
 */
import * as z from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Context } from "../context.js";
import { toolOk } from "../errors.js";
import {
    asLines,
    clampLimit,
    paginationNote,
    projectAccount,
    projectOrganization,
    projectPlanUse,
} from "../format/project.js";
import { defineTool } from "./register.js";

const OrganizationArg = z
    .string()
    .describe(
        "The PlanVortex organization id. Optional: resolved automatically when there is only one " +
            "to choose from, or when the server was configured with a default one.",
    )
    .optional();

export function registerContextTools(server: McpServer, ctx: Context): void {
    defineTool(
        server,
        ctx,
        {
            name: "list_organizations",
            title: "List organizations",
            description:
                "List the PlanVortex organizations this connection can reach, with their ids. Call this " +
                "first when a tool says id_organization is required, or when the user names an " +
                "organization you do not have an id for.",
            inputSchema: z.object({}),
            outputSchema: z.object({
                organizations: z.array(z.object({ id: z.string(), name: z.string() })),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (_args, context) => {
            const organizations = (await context.listOrganizations()).map(projectOrganization);
            const text =
                organizations.length === 0
                    ? "This connection does not reach any organization yet."
                    : asLines(organizations);
            return toolOk(text, { organizations });
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "list_accounts",
            title: "List connected accounts",
            description:
                "The social accounts connected to an organization: network, name, follower count " +
                "and whether the connection is broken. An account with error_code other than 0 " +
                "cannot publish until a person reconnects it, and that is usually the answer to " +
                "'why did this post not go out'. On LinkedIn, personal_profile marks the person's " +
                "own profile, as opposed to the pages they manage. On TikTok, tiktok_comments says " +
                "whether that account's comment inbox is turned on.",
            inputSchema: z.object({
                id_organization: OrganizationArg,
                social_network: z
                    .array(z.string())
                    .describe("Filter by network, e.g. ['instagram', 'linkedin'].")
                    .optional(),
                capability: z
                    .enum(["publications", "messages", "products", "webhooks", "persistent_menu", "comments"])
                    .describe("Only accounts whose network supports this capability.")
                    .optional(),
                limit: z.number().int().min(1).max(50).optional(),
                offset: z.number().int().min(0).optional(),
            }),
            outputSchema: z.object({
                accounts: z.array(
                    z.object({
                        id: z.string(),
                        social_network: z.string(),
                        name: z.string(),
                        username: z.string().optional(),
                        followers: z.number().optional(),
                        error_code: z.number(),
                        healthy: z.boolean(),
                        personal_profile: z
                            .literal(true)
                            .describe("A LinkedIn personal profile: it publishes, but has no comment inbox.")
                            .optional(),
                        tiktok_comments: z
                            .boolean()
                            .describe(
                                "TikTok only. false: this account has no comment inbox until a person turns " +
                                    "comments on in the PlanVortex panel.",
                            )
                            .optional(),
                    }),
                ),
                total: z.number(),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const page = await context.pv.accounts.list(idOrganization, {
                limit: clampLimit(args.limit),
                ...(args.offset === undefined ? {} : { offset: args.offset }),
                ...(args.social_network === undefined ? {} : { social_network: args.social_network }),
                ...(args.capability === undefined ? {} : { capability: args.capability }),
            });
            const accounts = page.data.map(projectAccount);
            const broken = accounts.filter((account) => !account.healthy);
            const warning =
                broken.length === 0
                    ? ""
                    : `\n\n${broken.length} account(s) are in error and cannot publish: ` +
                      `${broken.map((account) => account.name).join(", ")}. ` +
                      (context.config.mode === "hosted"
                          ? "Reconnecting needs a person: the user does it in the PlanVortex panel, on " +
                            "the Accounts page."
                          : "Reconnecting needs a person — use create_connect_link.");
            const note = paginationNote(accounts.length, page.total, args.offset ?? 0);
            return toolOk(`${asLines(accounts)}\n\n${note}${warning}`.trim(), {
                accounts,
                total: page.total,
            });
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "get_plan_use",
            title: "Get plan usage",
            description:
                "What the organization's plan allows and what it has already used: accounts, " +
                "integrations and how much can still be uploaded today. Check this before promising " +
                "the user a connected account — a plan limit is not a transient error and retrying " +
                "never fixes it. " +
                "PUBLICATIONS ARE UNLIMITED on every plan: the count is reported for context and " +
                "has no ceiling, so never refuse to schedule posts over it. What can stop a batch " +
                "is rate — a per-hour cap per account and a daily cap per network, both in " +
                "get_social_limits — and that one IS transient: waiting fixes it. STORAGE IS " +
                "UNLIMITED too. What has a limit is how much is uploaded in a day (daily_upload_mb), " +
                "shared by every organization of the client: it resets at midnight, and deleting " +
                "files does not free it up. On the free plan, replies from the inbox (comments and " +
                "private messages together) have a monthly limit too (replies_this_month); reading, " +
                "hiding and marking as read never count. The paid plans have no reply limit.",
            inputSchema: z.object({ id_organization: OrganizationArg }),
            outputSchema: z.object({
                limits: z.record(z.string(), z.unknown()),
                used: z.record(z.string(), z.unknown()),
                assigned: z.record(z.string(), z.unknown()),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const use = await context.pv.dashboard.use(idOrganization);
            const view = projectPlanUse(use);
            const rows = [
                //`limit` va como texto a proposito. Las publicaciones son ilimitadas desde el
                //02-09-2026, asi que `use.limits.publications` ya no existe — y `asLines` se come
                //los `undefined`, con lo que el agente veria un contador SIN techo y sin nadie que
                //le diga que no lo tiene. Un agente que rellena ese hueco solo acaba negandose a
                //programar.
                {
                    metric: "publications_this_month",
                    used: use.actual_use.publications ?? 0,
                    limit: "unlimited (rate-limited instead, see get_social_limits)",
                },
                { metric: "accounts", used: use.actual_use.accounts, limit: use.limits.accounts },
                { metric: "integrations", used: use.actual_use.integrations, limit: use.limits.integrations },
                ...(view.daily_upload === undefined
                    ? []
                    : [
                          {
                              metric: "daily_upload_mb",
                              used: view.daily_upload.used_mb,
                              limit: view.daily_upload.limit_mb,
                              resets_at: view.daily_upload.resets_at,
                          },
                      ]),
                ...(view.replies === undefined
                    ? []
                    : [
                          {
                              metric: "replies_this_month",
                              used: view.replies.used,
                              limit: view.replies.limit ?? "unlimited",
                              resets_at: view.replies.resets_at,
                          },
                      ]),
            ];
            return toolOk(asLines(rows), { limits: view.limits, used: view.used, assigned: view.assigned });
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "get_unread_counts",
            title: "Get unread counts",
            description:
                "How many comments and private messages are waiting, in one call. This is the " +
                "'what do I have today?' tool: start here, then use list_comments or " +
                "list_conversations to see what they are.",
            inputSchema: z.object({ id_organization: OrganizationArg }),
            outputSchema: z.object({ unread_comments: z.number(), unread_messages: z.number() }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            //Las dos a la vez: son independientes y el cubo de fichas las serializa igual.
            const [comments, messages] = await Promise.all([
                context.pv.comments.unreadCount(idOrganization),
                context.pv.messages.unreadCount(idOrganization),
            ]);
            return toolOk(`unread comments: ${comments}\nunread private messages: ${messages}`, {
                unread_comments: comments,
                unread_messages: messages,
            });
        },
    );
}
