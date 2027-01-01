/** Los grupos de publicaciones, para las dos herramientas que piden uno: `list_publications` y `get_group_results`. */
import type { Context } from "./context.js";
import { ToolInputError } from "./errors.js";

export interface GroupView {
    _id: string;
    name: string;
}

/** Igual que el servidor compara dos nombres: «January  LAUNCH» y «january launch» son el mismo */
const groupKey = (name: string): string => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * El grupo que se llama así, para filtrar por él. La API filtra por id y una persona dice el nombre,
 * así que se busca aquí; si no hay ninguno o encajan varios, el error trae los nombres para elegir.
 * Una lista vacía se leería como «ese grupo no tiene publicaciones».
 *
 * Va por `request` porque `planvortex` 0.14 no conoce los grupos.
 */
export async function findGroup(context: Context, idOrganization: string, name: string): Promise<GroupView> {
    const read = async (query: { search?: string; limit: number }): Promise<GroupView[]> => {
        const response = await context.pv.request<{ groups: GroupView[] }>({
            method: "GET",
            path: `/organizations/${idOrganization}/publication_groups`,
            query,
        });
        return response.data.groups;
    };
    const names = (groups: GroupView[]): string => groups.map((group) => `"${group.name}"`).join(", ");

    const matches = await read({ search: name, limit: 100 });
    const exact = matches.find((group) => groupKey(group.name) === groupKey(name));
    const found = exact ?? (matches.length === 1 ? matches[0] : undefined);
    if (found) {
        return found;
    }
    if (matches.length > 1) {
        throw new ToolInputError(`Several groups match "${name}": ${names(matches)}. Pass one full name.`);
    }
    const all = await read({ limit: 20 });
    throw new ToolInputError(
        all.length === 0
            ? "This organization has no groups yet. A post joins one with the group parameter of " +
                  "create_publication or update_publication."
            : `There is no group called "${name}". The latest ones are: ${names(all)}.`,
    );
}
