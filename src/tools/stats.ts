/**
 * Los números: cinco herramientas, todas de lectura.
 *
 * TRAMPA 14 EN TODAS ELLAS: **las métricas que faltan no son ceros.** Telegram y Bluesky no tienen
 * impresiones ni alcance en ninguna parte de su API —su `engagement_base` es `followers`—, y Google
 * Business ni siquiera publica. Si la herramienta rellena esos huecos con `0`, el modelo dirá que
 * el post no lo vio nadie, y eso es peor que no decir nada. Las claves que no existen **se omiten**
 * (lo hace `compactNumbers`) y la respuesta lleva la nota que lo explica. Es la misma decisión que
 * ya tomó la pantalla de estadísticas del panel.
 */
import * as z from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Context } from "../context.js";
import { toolOk } from "../errors.js";
import {
    asLines,
    clampLimit,
    commentAlerts,
    compactNumbers,
    paginationNote,
    projectConversations,
    projectGroupResult,
    projectPending,
    projectTopPublication,
    type GroupResult,
} from "../format/project.js";
import { findGroup } from "../groups.js";
import { defineTool } from "./register.js";

const OrganizationArg = z.string().describe("The PlanVortex organization id. Optional.").optional();
const FromDate = z.string().describe("ISO 8601 date. Defaults to the last 30 days.").optional();
const ToDate = z.string().describe("ISO 8601 date.").optional();

/**
 * Las métricas comparables entre redes, que son las únicas por las que se puede ordenar. Es una
 * lista CERRADA a propósito: no vale cualquier clave de `PublicationStats`, porque un ranking suma
 * redes distintas y sólo estas doce significan lo mismo en todas.
 */
const METRIC_NAME = z.enum([
    "engagement",
    "impressions",
    "reach",
    "likes",
    "comments",
    "shares",
    "saves",
    "clicks",
    "video_views",
    "followers",
    "followers_gained",
    "profile_views",
]);

/**
 * La nota que acompaña a cualquier respuesta de métricas. Va SIEMPRE, no sólo cuando falta algo:
 * un modelo que no la lee no sabe distinguir «cero» de «esta red no lo mide».
 */
const MISSING_METRICS_NOTE =
    "Metrics a network does not measure are left out rather than reported as zero. Telegram, " +
    "Bluesky and Slack have no impressions or reach at all — their engagement is measured against " +
    "followers, and on Slack the only metric there is at all is reactions — so an absent key " +
    "means 'not measured here', never 'nobody saw it'.";

/** Qué cuenta el bloque de conversaciones: sin esto, «received» se lee como mensajes sueltos */
const CONVERSATIONS_NOTE =
    "In the inbox figures, 'received' counts things that ask for an answer: a comment, a review, or " +
    "several private messages in a row from the same person. The time is the median, in clock time.";

/** Lo que un modelo lee mal en los resultados de los grupos: el primero como bueno y el que no compite como malo */
const GROUP_RESULTS_NOTE =
    "vs_your_average compares each row with the organization's own posts on the same networks over the " +
    "same days: 1x is its usual level, so the first row can still be below 1x. ranked false means too " +
    "few measured posts to compare, not a bad result. maturing true means the numbers are still " +
    "moving. A post can count in an AI plan and in a group at once, so do not add the rows up.";

export function registerStatsTools(server: McpServer, ctx: Context): void {
    defineTool(
        server,
        ctx,
        {
            name: "get_dashboard_summary",
            title: "Get dashboard summary",
            description:
                "The aggregate for a date range: posts published, totals by network, how many comments, " +
                "reviews and private messages came in, how many were answered and how long that took, " +
                "plus what needs attention now: unread comments and messages, low reviews without an " +
                "answer, accounts in error and posts that failed. This is the one call for 'how did " +
                "this month go?' and 'how fast do we answer?' — prefer it over stitching several " +
                "tools together. It adds up the organization and its child organizations.",
            inputSchema: z.object({
                id_organization: OrganizationArg,
                from_date: FromDate,
                to_date: ToDate,
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const dashboard = await context.pv.dashboard.summary(idOrganization, {
                ...(args.from_date === undefined ? {} : { from_date: args.from_date }),
                ...(args.to_date === undefined ? {} : { to_date: args.to_date }),
            });

            const rows: Record<string, unknown>[] = [
                {
                    range: `${dashboard.range.from_date} to ${dashboard.range.to_date}`,
                    //`publications.total` son las CREADAS en el rango, borradores y programadas incluidos
                    published: dashboard.publications?.published_by_day?.reduce(
                        (sum, day) => sum + (day.total ?? 0),
                        0,
                    ),
                    created: dashboard.publications?.total,
                    ...commentAlerts(dashboard.health),
                    unread_messages: dashboard.messages?.unread,
                    accounts_in_error: dashboard.health?.accounts_with_errors?.length,
                    failed_publications: dashboard.health?.publications_with_errors?.length,
                    drafts: dashboard.health?.total_drafts,
                },
            ];
            rows.push(...projectPending(dashboard, idOrganization));
            const conversations = projectConversations(dashboard);
            if (conversations) rows.push(conversations);

            const totals = compactNumbers(dashboard.publication_metrics?.total);
            if (Object.keys(totals).length > 0) rows.push({ totals: JSON.stringify(totals) });

            for (const entry of dashboard.publication_metrics?.by_network ?? []) {
                rows.push({
                    network: String(entry.social_network ?? "unknown"),
                    publications: entry.publications,
                    metrics: JSON.stringify(compactNumbers(entry.metrics)),
                });
            }
            const notes = conversations?.received === undefined ? [] : [CONVERSATIONS_NOTE];
            return toolOk([asLines(rows), ...notes, MISSING_METRICS_NOTE].join("\n\n"));
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "get_publication_stats",
            title: "Get one post's stats",
            description:
                "The measurements of a single post over time. Each point is the CUMULATIVE value " +
                "at that date, not that day's increment. Keys a network does not measure are " +
                "absent, never zero.",
            inputSchema: z.object({
                id_publication: z.string(),
                id_organization: OrganizationArg,
            }),
            outputSchema: z.object({
                id_publication: z.string(),
                social_network: z.string(),
                engagement_base: z.string().optional(),
                latest: z.record(z.string(), z.number()),
                series: z.array(z.object({ date: z.string(), metrics: z.record(z.string(), z.number()) })),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const stats = await context.pv.publications.stats(idOrganization, args.id_publication);
            const latest = compactNumbers(stats.latest?.metrics ?? stats.metrics);
            const series = stats.series.map((point) => ({
                date: point.collected_date,
                metrics: compactNumbers(point.metrics),
            }));
            const payload = {
                id_publication: stats.id_publication,
                social_network: String(stats.social_network),
                ...(stats.engagement_base === undefined
                    ? {}
                    : { engagement_base: String(stats.engagement_base) }),
                latest,
                series,
            };
            const body =
                Object.keys(latest).length === 0
                    ? "This post has no measurements yet. Stats are collected on a schedule, so a " +
                      "post published minutes ago will be empty."
                    : asLines([{ network: payload.social_network, latest: JSON.stringify(latest) }]);
            return toolOk(`${body}\n\n${MISSING_METRICS_NOTE}`, payload);
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "get_top_publications",
            title: "Get best performing posts",
            description:
                "The best performing posts of a range, ranked by one metric. This is the tool for " +
                "'what worked?'. Networks measure different things, so a ranking by impressions " +
                "silently leaves out the networks that have none — rank by engagement to compare " +
                "across all of them.",
            inputSchema: z.object({
                id_organization: OrganizationArg,
                from_date: FromDate,
                to_date: ToDate,
                metric: METRIC_NAME.describe(
                    "Which metric to rank by. Defaults to engagement, the one every network reports.",
                ).optional(),
                limit: z.number().int().min(1).max(50).optional(),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const result = await context.pv.dashboard.topPublications(idOrganization, {
                ...(args.from_date === undefined ? {} : { from_date: args.from_date }),
                ...(args.to_date === undefined ? {} : { to_date: args.to_date }),
                ...(args.metric === undefined ? {} : { metric: args.metric }),
                limit: Math.min(50, Math.max(1, args.limit ?? 10)),
            });
            const rows = (result.publications ?? []).map(projectTopPublication).map((row) => ({
                ...row,
                metrics: JSON.stringify(row.metrics),
            }));
            const body = rows.length === 0 ? "No posts with measurements in that range." : asLines(rows);
            return toolOk(`${body}\n\n${MISSING_METRICS_NOTE}`);
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "get_group_results",
            title: "Compare groups of posts",
            description:
                "How groups of posts did: the tool for 'how did the January launch do?' (pass its name " +
                "in group) and for 'which of my campaigns worked best?'. A group is the name that " +
                "create_publication and update_publication take in group. The AI plans the user can " +
                "read come in the same list. Each row adds up what its published posts achieved and " +
                "compares it with the user's own posts on the same networks. Rows are ordered by " +
                "interactions per measured post, not by the total, which only rewards having more " +
                "posts. For single posts use get_top_publications.",
            inputSchema: z.object({
                id_organization: OrganizationArg,
                group: z
                    .string()
                    .describe(
                        "Only the group with this name. Without dates it is measured whole, however old it is.",
                    )
                    .optional(),
                from_date: z
                    .string()
                    .describe(
                        "ISO 8601 date. A group counts only what it published in the range. Defaults to " +
                            "the last 30 days, except with group.",
                    )
                    .optional(),
                to_date: ToDate,
                social_network: z
                    .array(z.string())
                    .describe("Count only the posts on these networks.")
                    .optional(),
                sort: z
                    .enum([
                        "engagement_per_publication",
                        "engagement",
                        "impressions",
                        "reach",
                        "last_publish_date",
                    ])
                    .describe("Defaults to engagement_per_publication. Always highest or newest first.")
                    .optional(),
                limit: z.number().int().min(1).max(50).optional(),
                offset: z.number().int().min(0).optional(),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const name = args.group?.trim();
            const group = name ? await findGroup(context, idOrganization, name) : undefined;
            //Por `request` porque `planvortex` 0.14 no conoce los grupos
            const { data: results } = await context.pv.request<{
                range: { from_date: string; to_date: string };
                groups: GroupResult[];
                total: number;
            }>({
                method: "GET",
                path: `/organizations/${idOrganization}/publication_groups/results`,
                query: {
                    ...(group === undefined ? {} : { group: [group._id] }),
                    ...(args.from_date === undefined ? {} : { from_date: args.from_date }),
                    ...(args.to_date === undefined ? {} : { to_date: args.to_date }),
                    ...(args.social_network === undefined ? {} : { social_network: args.social_network }),
                    ...(args.sort === undefined ? {} : { sort: args.sort }),
                    limit: clampLimit(args.limit),
                    ...(args.offset === undefined ? {} : { offset: args.offset }),
                },
            });

            if (results.total === 0) {
                return toolOk(
                    "No group and no AI plan published anything in that range. Posts join a group with the " +
                        "group parameter of update_publication, also when they are already published.",
                );
            }
            //Un grupo pedido por su nombre sale aunque no haya publicado, y entonces no hay días que decir
            const nothingOut = group !== undefined && results.groups[0]?.publications.published === 0;
            const inRange = args.from_date !== undefined || args.to_date !== undefined;
            return toolOk(
                [
                    nothingOut
                        ? `Nothing from this group ${inRange ? "went out in that range" : "has gone out yet"}, so there is nothing to measure.`
                        : `Measured from ${results.range.from_date} to ${results.range.to_date}.`,
                    asLines(results.groups.map(projectGroupResult)),
                    paginationNote(results.groups.length, results.total, args.offset ?? 0),
                    GROUP_RESULTS_NOTE,
                    MISSING_METRICS_NOTE,
                ].join("\n\n"),
            );
        },
    );

    defineTool(
        server,
        ctx,
        {
            name: "get_account_metrics",
            title: "Get account metrics",
            description:
                "Followers and how they moved over time for one connected account. Which series " +
                "exist depends on the network, so ask for a range and read what comes back rather " +
                "than assuming a metric is there.",
            inputSchema: z.object({
                id_account: z.string(),
                id_organization: OrganizationArg,
                from_date: FromDate,
                to_date: ToDate,
                names: z.array(z.string()).describe("Limit to these metric names.").optional(),
            }),
            annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args, context) => {
            const idOrganization = await context.resolveOrganization(args.id_organization);
            const metrics = await context.pv.accounts.metrics(idOrganization, args.id_account, {
                ...(args.from_date === undefined ? {} : { from_date: args.from_date }),
                ...(args.to_date === undefined ? {} : { to_date: args.to_date }),
                ...(args.names === undefined ? {} : { names: args.names }),
            });
            const rows = (metrics.stats ?? []).map((row) => ({
                name: row.name,
                date: row.date,
                value: row.value,
            }));
            const body =
                rows.length === 0
                    ? "This account has no metrics in that range. Stats are collected on a " +
                      "schedule and some networks publish none at all."
                    : asLines(rows);
            return toolOk(`${body}\n\n${MISSING_METRICS_NOTE}`);
        },
    );
}
