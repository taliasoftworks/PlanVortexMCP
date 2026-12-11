/**
 * La validación previa de una publicación, **antes** de tocar la API.
 *
 * TRAMPA 13 DEL ROADMAP, que es más sutil de lo que parece. Los catálogos son datos estáticos y
 * cacheables: son un `resource` de libro. Pero **muchos clientes MCP no leen los resources por su
 * cuenta** — los ofrecen para que el *usuario* los adjunte a mano. Si la validación de «¿caben
 * estos caracteres en LinkedIn?» depende de que alguien adjunte un resource, no ocurre nunca.
 *
 * Por eso los límites viven en TRES sitios a la vez, y no es duplicación: el `resource` (para quien
 * lo lea), la herramienta `get_social_limits` (para que el modelo pueda preguntarlo) y **esto**,
 * que es la única de las tres que no se puede saltar.
 *
 * Y valida aquí y no allí por una razón de calidad, no de rendimiento: un error nuestro es
 * inmediato y explica qué cambiar; un 907 del servidor es un viaje de ida y vuelta para decir lo
 * mismo peor.
 *
 * Los números salen de `CONSTANT.SOCIAL_LIMITS` del servidor, leídos por la librería. Nunca se
 * copian aquí: quien valida un límite es quien tiene derecho a anunciarlo, y PlanVortexWeb ya
 * demostró lo que pasa cuando cada uno guarda su copia — el compositor contaba LinkedIn hasta 3.000
 * mientras `validateCharacters` rechazaba en 1.300.
 */
import type { SocialCapabilities, SocialLimits } from "planvortex";

export interface LimitProblem {
    /** La frase que lee el modelo, con el número exacto que sobra. */
    message: string;
}

/**
 * Cuenta el texto en las DOS unidades que hacen falta, que no son intercambiables.
 *
 * TRAMPA DE BLUESKY, heredada del servidor: su texto tiene 300 *grafemas* **y** 3.000 *bytes*, y
 * `.length` miente en las dos direcciones. Un emoji de familia son 11 unidades UTF-16, **un**
 * grafema y **25 bytes**: 121 de ellos caben de sobra en 300 grafemas y se pasan de 3.000 bytes.
 * Por eso se cuenta con `Intl.Segmenter` y con `Buffer.byteLength`, y por eso el servidor publica
 * los dos números (`characters.bluesky` y `max_post_bytes.bluesky`).
 */
export function countText(text: string): { graphemes: number; bytes: number } {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    //Se recorre el iterador en vez de materializarlo: `[...segment(text)]` construiría un array
    //entero con cada grafema sólo para preguntarle la longitud.
    const iterator = segmenter.segment(text)[Symbol.iterator]();
    let graphemes = 0;
    while (!iterator.next().done) graphemes += 1;
    return { graphemes, bytes: Buffer.byteLength(text, "utf8") };
}

/**
 * LA UNIDAD de cada tope la publica el servidor desde la fase 1 de la 61 (`character_units` y
 * `title_units` en `GET /social_limits`). Este fichero contaba grafemas en todas las redes menos
 * Pinterest, y en X eso falla en las dos direcciones: X cuenta PESO, donde un enlace son 23 mida lo
 * que mida y un kanji son 2. Un tuit de 250 letras con un enlace de 80 son 331 grafemas, aquí se
 * rechazaba, y X lo publica (pesa 274).
 *
 * La versión publicada de `planvortex` aún no tipa estos dos mapas; por eso se leen con este tipo.
 */
type LimitsWithUnits = SocialLimits & {
    character_units?: Record<string, string>;
    title_units?: Record<string, string>;
};

/**
 * Cuenta un texto, ya recortado como lo recorta el servidor, en la unidad que declara. Devuelve
 * `undefined` cuando aquí no se sabe contar en ella, y entonces NO se valida en local: que conteste
 * la API. Es el caso de `x_weighted` (el peso lo calcula `twitter-text`, que no viaja en este
 * paquete; el 910 del servidor trae el peso y el tope en `data`), de una unidad nueva y de un
 * servidor anterior a la fase, que no manda unidades.
 */
export function countInUnit(text: string, unit: string | undefined): number | undefined {
    switch (unit) {
        case "utf16":
            return text.length;
        case "graphemes":
            return countText(text).graphemes;
        case "code_points":
            return Array.from(text).length;
        default:
            return undefined;
    }
}

/**
 * Todo lo que se puede saber sin llamar a nadie. Devuelve la lista de problemas: si está vacía, la
 * publicación puede irse a la API.
 */
export function validatePublication(
    limits: SocialLimits,
    input: {
        social_network: string;
        text?: string | undefined;
        title?: string | undefined;
        files?: readonly string[] | undefined;
    },
): LimitProblem[] {
    const network = input.social_network;
    const problems: LimitProblem[] = [];
    const text = input.text ?? "";
    //El servidor mide el texto recortado: un salto de línea al final no cuenta.
    const { graphemes, bytes } = countText(text.trim());
    const units = limits as LimitsWithUnits;

    //Cada red en SU unidad (ver `countInUnit`). PINTEREST, por ejemplo, no cuenta en grafemas en
    //ninguno de sus dos campos: la descripción en `utf16` —acepta 800 puntos de código pero GUARDA
    //sólo las 800 primeras unidades— y el título en `code_points`. Los grafemas son siempre la
    //MENOR de las cuentas, así que con ellos se dejaba pasar lo que el servidor rechaza con el 995.
    const textLength = countInUnit(text.trim(), units.character_units?.[network]);
    const maxCharacters = limits.characters?.[network];
    if (
        textLength !== undefined &&
        maxCharacters !== undefined &&
        maxCharacters > 0 &&
        textLength > maxCharacters
    ) {
        problems.push({
            message:
                `The text is ${textLength} characters and ${network} allows ${maxCharacters}. ` +
                `Remove ${textLength - maxCharacters} characters.` +
                (units.character_units?.[network] === "utf16" && textLength !== graphemes
                    ? ` ${network} counts an emoji as two or more characters.`
                    : ""),
        });
    }

    const maxBytes = limits.max_post_bytes?.[network];
    if (maxBytes !== undefined && maxBytes > 0 && bytes > maxBytes) {
        problems.push({
            message:
                `The text is ${bytes} bytes and ${network} allows ${maxBytes}. This limit is ` +
                "counted in bytes, not characters: emoji and accented letters cost several bytes " +
                "each, so a text well inside the character limit can still be too long.",
        });
    }

    //`title_characters` usa `0` para «esta red no tiene campo de título», nunca una clave ausente.
    const maxTitle = limits.title_characters?.[network];
    if (input.title) {
        if (maxTitle === 0) {
            problems.push({
                message: `${network} has no title field. Put everything in the text instead.`,
            });
        } else if (
            maxTitle !== undefined &&
            (countInUnit(input.title.trim(), units.title_units?.[network]) ?? 0) > maxTitle
        ) {
            problems.push({
                message: `The title is longer than the ${maxTitle} characters ${network} allows.`,
            });
        }
    }

    //`total_images` cuenta IMÁGENES y aquí sólo hay ids, sin saber qué es cada fichero. Con un tope
    //mayor que 0 da igual (un vídeo es un elemento más del carrusel), pero el 0 de YouTube quiere
    //decir «sólo vídeo», no «nada»: comparar con él rechazaba TODO vídeo de YouTube. Una red sin
    //imágenes que admite vídeo acepta UN fichero, y si es una imagen lo dice el servidor (943).
    const maxImages = limits.total_images?.[network];
    const onlyVideo = maxImages === 0 && (limits.video_duration_in_seconds?.[network] ?? 0) > 0;
    const maxFiles = onlyVideo ? 1 : maxImages;
    const files = input.files ?? [];
    if (maxFiles !== undefined && maxFiles >= 0 && files.length > maxFiles) {
        problems.push({
            message: onlyVideo
                ? `${network} takes exactly one video per post, and ${files.length} files were given.`
                : maxFiles === 0
                  ? `${network} does not accept media on this kind of post.`
                  : `${files.length} files were given and ${network} accepts ${maxFiles}.`,
        });
    }

    if (!text.trim() && files.length === 0) {
        problems.push({ message: "A post needs text, media, or both. This one has neither." });
    }

    return problems;
}

/**
 * Los dos campos que sólo tienen algunas redes —hoy, Pinterest—, validados con la matriz de
 * capacidades del servidor y no con una lista de aquí.
 *
 * El DESTINO (el tablero) es la razón de que exista: sin él el servidor no rechaza nada, guarda la
 * publicación en `withErrors` con el 987 y nadie la intenta. Un modelo que no sabe de tableros
 * publica en Pinterest, lee «creada» y da el pin por hecho. Y al revés los dos: en una red sin esos
 * campos el servidor los BORRA en silencio, así que un `link` en Facebook «funciona» y no hace nada
 * — mejor decirlo que dejar al modelo creer que puso un enlace.
 */
export function validateNetworkFields(
    capabilities: Record<string, SocialCapabilities | undefined>,
    input: {
        social_network: string;
        destination?: string | undefined;
        link?: string | undefined;
        visibility?: string | undefined;
        interactions?: object | undefined;
        commercial_content?: { branded_content?: boolean | undefined } | undefined;
        made_for_kids?: boolean | undefined;
        creating: boolean;
    },
): LimitProblem[] {
    const network = input.social_network;
    const capability = capabilities[network];
    //Una red que esta versión no conoce no se juzga: que lo diga el servidor.
    if (capability === undefined) return [];
    const problems: LimitProblem[] = [];

    //Los campos de la auditoría de TikTok y de YouTube. La librería de esta versión no tipa esas
    //capacidades todavía, pero el servidor las manda: se leen por nombre.
    const has = capability as unknown as Record<string, boolean | undefined>;
    if (input.visibility !== undefined && !has.visibility) {
        problems.push({
            message: `${network} has no visibility setting: every post there is visible to its audience. Remove visibility.`,
        });
    }
    if (input.interactions !== undefined && !has.interactions) {
        problems.push({
            message: `${network} has no interaction settings (comments, Duet, Stitch). Remove interactions.`,
        });
    }
    if (input.commercial_content !== undefined && !has.commercial_content) {
        problems.push({
            message: `${network} has no commercial content disclosure. Remove commercial_content.`,
        });
    }
    if (input.made_for_kids !== undefined && !has.made_for_kids) {
        problems.push({
            message: `${network} has no made-for-kids setting (only YouTube does). Remove made_for_kids.`,
        });
    }
    if (
        input.commercial_content?.branded_content === true &&
        input.visibility !== undefined &&
        ["private", "followers"].includes(input.visibility)
    ) {
        problems.push({
            message:
                "A paid partnership (branded_content) cannot be private on TikTok: it has to be visible " +
                "to everyone (public) or to friends. Ask the user which one, or whether it is not a paid partnership.",
        });
    }

    if (capability.destinations) {
        if (input.creating && !input.destination) {
            problems.push({
                message:
                    `A ${network} post has to say where it goes inside the account (on Pinterest, ` +
                    "the board). Call list_destinations with this account and pass one id as " +
                    "destination_id; ask the user which board if it is not obvious.",
            });
        } else if (input.destination !== undefined && !/^\d+$/.test(input.destination)) {
            problems.push({
                message:
                    `"${input.destination}" is not a board id. Pass the id from list_destinations ` +
                    "(a string of digits), never the board's name.",
            });
        }
    } else if (input.destination) {
        problems.push({
            message: `${network} has no destinations: the account itself is where the post goes. Remove destination_id.`,
        });
    }

    if (input.link) {
        if (!capability.link) {
            problems.push({
                message:
                    `${network} has no separate link field. Put the URL inside the text instead, ` +
                    "or remove link.",
            });
        } else if (!/^https?:\/\/\S+$/i.test(input.link)) {
            problems.push({ message: `link has to be an http(s) URL; "${input.link}" is not.` });
        }
    }

    return problems;
}

/** Las redes que el catálogo conoce, para decirle al modelo cuáles hay cuando escribe una mal. */
export function knownNetworks(limits: SocialLimits): string[] {
    return Object.keys(limits.characters ?? {}).sort();
}
