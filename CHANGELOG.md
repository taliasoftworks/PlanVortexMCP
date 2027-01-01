# Changelog

All notable changes to `planvortex-mcp` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.22.0] — 2027-01-01

**Posts prepared together can share a group**, so you can ask for them, and for how they did, by its name.

### Added

- `create_publication` and `update_publication` take `group`: a name such as "January launch". The first post
  creates the group and the rest join it by sending the same name. In `update_publication` an empty string takes
  the post out.
- Both take `written_with_assistant` too: the assistant says that it wrote the text, and not that the user
  dictated it. It is stored for comparing those posts with the rest and is never sent to the network.
- `list_publications` takes `group`, the name. With one that does not exist, the answer lists the groups there are.
- `get_group_results`, a new tool: "how did the January launch do?" and "which of my campaigns worked best?". It
  says what each group achieved with its published posts and compares it with your usual posts on the same networks.
  A group asked for by name is measured whole; with dates, only what it published in them. The AI plans come in the
  same list. The hosted connection of ChatGPT shows it once OpenAI approves it.
- `get_publication` says the group of the post and where it was created (`created_from`: the panel, an assistant,
  the API, the AI planner or an RSS feed).

### Changed

- `update_publication` works on a published post when it only carries `group` or `written_with_assistant`. Nothing
  is sent to the network. Any other change to a published post is still refused.
- The `weekly_plan` and `publish_from_brief` prompts suggest a group name for the posts they prepare.

## [0.21.0] — 2026-12-31

**The assistant can say how fast you answer**: `get_dashboard_summary` brings the comments, reviews and private
messages of the period, how many got an answer and how long it took.

### Added

- `get_dashboard_summary` answers "how fast do we reply?": how many comments, reviews and private messages came
  in, how many were answered and the median time to the first answer, each with the previous period. It also gives
  the unread comments and the reviews of one or two stars without an answer, and says which organization they are
  in when it is not the one asked for.

### Fixed

- `published` in `get_dashboard_summary` was the number of posts created in the range, drafts and scheduled ones
  included. It is now the number that went out, and the other one is `created`.
- The description of `get_dashboard_summary` no longer promises the plan usage, which it never returned: that is
  `get_plan_use`.

## [0.20.1] — 2026-12-29

### Fixed

- Error 2601 (the network rejected the action on a comment) now quotes what the network answered, with its HTTP
  status, and tells the assistant to pass it on to the user. Before, it said "read the message above" and there was
  nothing above to read: the server sends that sentence in `data.error` and the advice left it out.
- `get_comment_thread` no longer says that reading a thread on X costs one credit per reply. The rate is
  PlanVortex's and it changed; the answer says what each read spent.

## [0.20.0] — 2026-12-23

**A private message and a reply to a comment can carry a file**: a photo or a video from the file library.

### Added

- `send_message` takes `files`: one upload id from `upload_media`, sent as a `file_message`, with the text optional.
  Messenger, Instagram and WhatsApp take it. On Messenger and Instagram the network sends the text first as a
  message of its own, and the answer says so. If the text went out and the file did not, the tool says that instead
  of "sent", and tells the assistant not to send the text again. A template cannot carry a file.
- `reply_to_comment` takes `files` the same way, and `text` becomes optional when there is a file: with one it is
  the caption, and only LinkedIn requires it. Facebook, Threads, LinkedIn, Bluesky, Discord, Telegram and X take it.
- `get_social_capabilities` reports `message_files` and `reply_files` per network: the images and videos it takes
  there, how heavy, and what happens to the text. A server from before December 2026 does not publish them and the
  two columns are left out. A PDF is not listed: from here files go by upload id, and the library does not keep
  PDFs.
- Errors 1518 (the network does not take that file there) and 1509 (more than one file) have their own advice:
  which case it is, the weight limit when that is the reason, and to offer the text alone where the network takes no
  file. Before, 1509 got the 24-hour window advice and 1518 the generic one.

### Changed

- `upload_media` says its id is also what `send_message` and `reply_to_comment` take in `files`.

## [0.19.0] — 2026-12-22

**The comment and message inbox works on the free plan**, with a monthly number of replies, and the assistant now
hears what that means.

### Added

- `get_plan_use` reports `replies_this_month`: the replies sent from the inbox this month, comments and private
  messages together, the limit (`unlimited` on the paid plans) and when it starts again. It goes inside `limits` and
  `used`, like the daily upload, so the output schema does not change. A server from before December 2026 does not
  send it and the row is left out.

### Changed

- Error 515 is now the free plan's replies running out. The advice gives how many were sent, the limit and when it
  starts again, tells the assistant not to retry and not to send the reply another way, and says reading, hiding and
  marking as read still work.
- Error 516 on the free inbox says which case it is: a message to someone who has not written first, a template, or
  the X inbox. Without that data it is the plan advice it always was. Neither one pushes the user to pay.
- The descriptions of `list_comments`, `reply_to_comment`, `send_message` and `get_plan_use` say what changes on the
  free plan.

## [0.18.1] — 2026-12-21

### Changed

- The links to the documentation point to its page about assistants,
  <https://planvortex.com/en/docs/ai-assistants>: the README, the manifests, the text of `--help`, the message
  shown when the credentials are missing and `resource_documentation` in the hosted server's metadata.

## [0.18.0] — 2026-12-17

**No PlanVortex plan limits storage any more**, so the assistant stops hearing about it.

### Changed

- **`get_plan_use` drops `storage_mb` and gives `daily_upload_mb`**: what the client has uploaded
  today, its daily limit and when it resets. In `structuredContent`, `space` is gone from `limits`,
  `used` and `assigned`, and the daily figures come inside `limits` and `used`, so the output schema
  does not change. The description says that storage is unlimited and that deleting files does not
  free up the daily limit.
- **`upload_media` says that files expire**: one that nobody uses is deleted after 30, 60 or 90 days,
  depending on the plan, so a file should be uploaded when it is going to be used.
- The `weekly_plan` prompt no longer asks to check the storage.

### Fixed

- **Error 815 (daily upload limit) has its own advice.** It used to get the one for rejected files:
  check the format and upload it again. Now it gives the figures and the time of the reset, and says
  not to retry before then and not to suggest deleting files.
- **Error 718 (an account paused by the plan) is no longer treated as a broken account.** The
  account is still connected: the plan has fewer account slots than connected accounts. The advice
  says that reconnecting or retrying will not help and that the active accounts are chosen in the
  PlanVortex panel, without telling the user to pay for more.

## [0.17.0] — 2026-12-14

### Changed

- **Each network's text is checked in the unit the server declares**, read from the new
  `character_units` and `title_units` in the social limits. Threads now counts graphemes, so 300
  emojis fit in its 500, and a Pinterest title counts code points. **X is no longer checked
  locally**: it counts weight (every link counts 23 however long it is, an emoji or a Chinese,
  Japanese or Korean character counts 2), and counting graphemes rejected posts with a long link
  that X publishes. The server answers `910` with the weight and the limit instead.
  `get_social_limits` shows each network's `characters_unit` and `title_unit`.

## [0.16.0] — 2026-12-01

### Added

- **`upload_media` takes `ai_generated` and `ai_tool`**, to declare that a file is made or edited
  with AI. The description tells the assistant to set it when the user says so or when it
  generated the file itself, and never to guess: without it, PlanVortex reads the AI mark the file
  carries in its metadata (C2PA or IPTC). TikTok shows its AI-generated label on marked files.
  The mark goes in a `PUT` after the upload until the `planvortex` dependency sends it itself.
- The `ai_generated` of an upload says who says so: `source` is `planvortex`, `user` or
  `detected`, with `tool` and `found_in` when known.

## [0.15.0] — 2026-11-20

### Added

- **`mark_conversation_read`**: tells the social network that the user has read a private
  conversation, and **the contact sees it** (blue ticks on WhatsApp, "Seen" on Messenger and
  Instagram). Reading with `list_messages` marks the thread read in PlanVortex only, on purpose: an
  assistant that summarises the inbox should not tell customers that somebody saw their message.
  `send_message` marks it on its own before sending, so the new tool is for when the user has
  read a conversation without replying. It answers `network_read`, which is `false` when the
  network has no read receipts, refused, or on WhatsApp when the last message is over 30 days old.
  It is a write tool (`readOnlyHint: false`, `destructiveHint: false`, `openWorldHint: true`), so
  `PLANVORTEX_MCP_READ_ONLY` now removes ten tools, and a connection that only granted read access
  does not see it. The catalogue goes from 31 to 32 tools; on ChatGPT a new tool stays hidden until
  OpenAI approves it. It needs PlanVortex's server from 17 November 2026; until the `planvortex`
  library has the method, the tool calls the route through `request`.
- **TikTok comments.** PlanVortex's server reads and answers TikTok comments now, account by
  account: a person turns them on in the PlanVortex panel, with one more authorization of the
  account on TikTok (personal or Business). `list_accounts` says which TikTok accounts have them
  (`tiktok_comments`, only on TikTok accounts), the server instructions say it, and the comment
  tools work on them with no other change. Error 2600 on a TikTok account now sends the model to
  the panel instead of to LinkedIn pages, and 2603 (hiding your own comment), 2804 (comments have
  to be turned on again), 2805 (TikTok throttling) and 2809 (TikTok keeps the comment hidden) each
  get their own advice instead of the generic one.

## [0.14.0] — 2026-11-13

**The repository root is now an [Agent Plugins](https://agent-plugins.org) plugin.** `plugin.json`
and `mcp.json` describe the server for the plugin directories that scan a repository, such as
cursor.directory. `mcp.json` starts it with `npx -y planvortex-mcp` and carries no credentials:
the standard forbids secrets in that file, so `PLANVORTEX_CLIENT_ID` and `PLANVORTEX_CLIENT_SECRET`
still come from the client's environment. Neither file is part of the npm package.

### Added

- **`get_social_capabilities` has a `statistics` column**: whether PlanVortex reads any metric of
  that network. It is `true` on every network but WhatsApp, so an assistant no longer offers
  `get_account_metrics` on an account that will only ever answer with an empty series.

## [0.13.4] — 2026-11-10

**A comment or a message that is only a photo no longer reads as empty.** `list_comments`,
`get_comment_thread` and `list_messages` add a `files` line to every row that carries something
besides its text: the kind of each file, in order (`image`, `video`, `audio`, `document`), and
that they open in the PlanVortex panel. A Google Business review with stars and a photo, a Facebook
comment that is just a sticker or a WhatsApp voice note used to reach the assistant as a row with no
text, and the assistant took it for an empty one. Only the kind travels: PlanVortex does not store
these files, and their links expire or need a token. The line goes in the text the assistant reads
and **not** in `structuredContent`: the output schemas forbid extra keys, and a published ChatGPT
plugin keeps the schema it was approved with. No tool, description or schema changes.

## [0.13.3] — 2026-11-10

**Glama can connect to the hosted server.** Its client ID metadata document
(`https://glama.ai/api/app/mcp/oauth/client-metadata.json`) joins the connector clients accepted by
default. Glama uses it for the health check of its connector listing, which initializes a session
and lists the tools with a test account, and anyone using Glama can connect their own PlanVortex
account through it. The authorization server still has to accept the document: with Keycloak, a
client policy that trusts `glama.ai`. A deployment that sets `PLANVORTEX_MCP_CONNECTOR_CLIENTS`
keeps its own list and gets nothing new.

## [0.13.2] — 2026-11-10

**The hosted server tells the API which assistant is calling.** Its `User-Agent` goes from
`planvortex-mcp/x.y.z (hosted)` to `planvortex-mcp/x.y.z (hosted; <azp>)`, where `<azp>` is the
connector client the assistant signed in with (`mcp-claude`, `mcp-chatgpt`, Claude Code's client ID
metadata document…). The exchanged token that reaches the API carries `azp=planvortex_mcp` for
everybody, so without this the API could not tell Claude, Claude Code and ChatGPT apart in its usage
records. Nothing changes for stdio or `--http`.

**The hosted server can prove to Glama that the connector is ours.** With
`PLANVORTEX_MCP_GLAMA_CLAIM` set, it answers `GET <endpoint>/.well-known/glama.json` (for us,
`/mcp/.well-known/glama.json`) with the JSON Glama asks for, `$schema` plus `claim`, without
authentication. It hangs off the endpoint and not the root because Glama verifies that one URL, not
the host. Without the variable the route is a `404`, like the OpenAI domain challenge.

## [0.13.1] — 2026-11-02

**A YouTube video can be published again.** `create_publication` and `update_publication` checked
the number of files against `total_images`, which is `0` on YouTube because YouTube only publishes
video. Every YouTube post with its video was refused with "youtube does not accept media on this
kind of post", in every mode. A network with no images that takes video now accepts one file, and
two or more get a message that says it takes exactly one video. A network that takes neither
images nor video still refuses any file.

## [0.13.0] — 2026-10-20

**The hosted server gets ready for ChatGPT.** Nothing changes for stdio, for `--http` or for
Claude. Three things in `--hosted`:

- **`mcp-chatgpt` is an accepted connector by default.** ChatGPT connects with a predefined,
  confidential client, because Keycloak does not accept OpenAI's client ID metadata document.
  `PLANVORTEX_MCP_CONNECTOR_CLIENTS` still overrides the whole list.
- **`/.well-known/openai-apps-challenge`** serves the token in `PLANVORTEX_MCP_OPENAI_APPS_CHALLENGE`
  as plain text. OpenAI's submission portal reads it to verify that the domain is ours. Without the
  variable the route answers 404, and a token with spaces inside stops the server from starting
  instead of failing the verification later.
- **Every tool declares the scope it needs** in `_meta.securitySchemes`: OAuth with
  `planvortex:read` for the read tools and `planvortex:write` for the write tools. OpenAI wants it
  per tool even when the whole server needs a token. Outside hosted mode there is no OAuth, so
  nothing is announced.

The tool list is the same, so the listings that are already published see no change.

## [0.12.0] — 2026-10-15

**TikTok asks the user before posting, and so does this server.** TikTok's content sharing
guidelines require that the person chooses, with nothing preselected, who can see a post (among
the options their account allows right now), whether people can comment, Duet or Stitch, and
whether it is commercial content. `create_publication` and `update_publication` take three new
arguments for it: `visibility`, `interactions` (`comments`, `duet`, `stitch`) and
`commercial_content` (`your_brand`, `branded_content`).

There is no new tool. A TikTok post without those choices is not sent: `create_publication`
reads what that account allows from PlanVortex and answers with all of it (the account's
nickname, the visibilities it allows, the interactions the creator turned off, the labels TikTok
will add, and the Music Usage Confirmation the user agrees to), so the model can ask in one go and
call again. A visibility the account does not allow, a paid partnership set to private, or an
account TikTok is not taking posts from today are stopped before anything is sent. The tool list
stays the same on purpose: it is a contract with installed clients and with the directory reviews.

- `made_for_kids` for YouTube videos (COPPA), and `visibility` there too (`public`, `unlisted`,
  `private`). Until now a video always went out public and not made for kids.
- `get_social_capabilities` shows `visibility`, `interactions`, `commercial_content`,
  `made_for_kids` and `publish_settings`.
- Errors 2500-2599 explain that the fix is asking the user again, not retrying. With `planvortex`
  0.14 they arrive with no family, like 2600.
- Those settings on a network that does not have them are refused with a message, instead of
  being deleted by the server without a word.

The account's settings are read with `pv.request`: `accounts.publishSettings()` arrives in the
next `planvortex` release, and this server still depends on 0.14.

## [0.11.1] — 2026-10-07

**One log line per call in hosted mode.** At `info`, `--hosted` only logged the requests it
refused, so when someone said "it doesn't work" there was nothing to look up. Now every request
that gets past authentication writes one line when it ends:

```
[planvortex-mcp] info: llamada {"sub":"38a7f4f2-…","client":"https://claude.ai/oauth/mcp-oauth-client-metadata","method":"tools/call","tool":"list_accounts","outcome":"error","code":703,"status":200,"ms":97}
```

- Tool calls are logged at `info`, whether they work or fail, with the PlanVortex error code when
  the API said no. Everything else (discovery, listings, and the `subscriptions/listen` that Claude
  sends every four minutes) is logged at `debug`. Anything the protocol rejects with a 4xx or 5xx is
  logged at `warn`.
- The request that exchanged the token carries `exchange_ms`, which shows how often exchanges
  happen and how long Keycloak takes.
- The line holds the person's Keycloak id (`sub`) and the assistant client. It never holds a token,
  the arguments or the result.
- stdio and `--http` log exactly what they logged before.

## [0.11.0] — 2026-10-07

**LinkedIn personal profiles.** LinkedIn now connects the personal profile of whoever authorizes
as well as the pages they manage. A profile publishes, but it has no comment inbox: LinkedIn does
not let any app read the comments on a profile. The assistant is told so in three places:

- `list_accounts` marks the profile with `personal_profile: true`, so it can tell the person from a
  page that is usually named almost the same.
- The server instructions and `get_comment_thread` say that only LinkedIn pages have comments.
- Error 2600 (this account has no inbox) gets its own advice: do not retry, and look for the
  LinkedIn pages in `list_accounts`. With `planvortex` 0.14 that code has no family, so it used to
  get the generic advice. Error 945 (the whole network has no comments) no longer gets the
  publication advice either, which told the model to fix the post.

## [0.10.0] — 2026-10-07

**A hosted, multi-user mode.** `planvortex-mcp --hosted` (or `PLANVORTEX_MCP_MODE=hosted`) serves
many people at once over HTTP, each signed in with OAuth, with no app credentials anywhere. It is
the mode PlanVortex runs itself; stdio and `--http` are unchanged.

**And the tool annotations say what the tools really do.** Publishing, sending a message or a
reply, editing or retrying a post, hiding a comment and creating an AI plan are now
`destructiveHint: true`, so a client that honours the hints asks before each of them. Nothing was
deleted or added: the server still cannot remove anything. What changed is the definition — an
irreversible send counts as destructive, which is how Claude and ChatGPT review a connector.

### Added

- **`--hosted`.** Each request must bring an access token issued by PlanVortex's Keycloak for this
  server and for an accepted assistant client. It is verified against the realm's keys (signature,
  `iss`, `aud`, `exp`, `azp` and the `planvortex:read` scope) and exchanged for a token of the
  server's own (RFC 8693) before anything reaches the API. Without a valid token the answer is a
  `401` with a `WWW-Authenticate` that points at `/.well-known/oauth-protected-resource`, which the
  server also serves. A Keycloak that does not answer is a `503`, not a `401`.
- **Everything is per person** in that mode: the exchanged token, the list of organizations (cached
  one minute), the duplicate guard and the rate limit, plus a ceiling for all of them together.
- **`planvortex:write`** decides whether the write tools are listed. Creating AI plans is not
  available in hosted mode, and neither is `create_connect_link`: a connection link can only be
  issued to an app, so the server tells the model that accounts are connected in the PlanVortex
  panel, on the Accounts page.
- Error messages in hosted mode talk about the user's role instead of an app and its environment
  variables.

### Changed

- **Every tool declares `readOnlyHint`, `destructiveHint` and `openWorldHint` explicitly**, and
  its title also inside `annotations` for clients that look for it there. `destructiveHint` is
  `true` on `create_publication`, `update_publication`, `retry_publication`, `create_ai_plan`,
  `reply_to_comment`, `hide_comment` and `send_message`; `upload_media`, `mark_comment_read` and
  `create_connect_link` stay `false`, because they only add or change something private.
- `upload_media` is now `openWorldHint: true`: given a URL, this server downloads it from
  anywhere on the internet.
- **Plan limits are explained, not sold.** The messages for a plan limit (1300-1408 and 511, 515,
  516, 542) and for the API rate limit (545) no longer tell the user that their plan "has to grow"
  or needs to be bigger: they say the feature is not part of the current plan and point at
  `get_plan_use`.
- `get_publication` no longer returns the network's `external_identifier`, and comments no longer
  carry the network's `external_id`. No tool takes either of them, and the post's link is still in
  `url`.
- Tool descriptions say "this connection" instead of "this app" where it could be either.
- Depends on `jose`, for the token verification.

### Fixed

- The advice for a network's daily publishing cap (979) told the model to schedule the rest with
  `publish_post`, a tool that does not exist. It is `create_publication`.

## [0.9.1] — 2026-10-03

**A slow Instagram video no longer gets published twice.** When Meta takes more than ~30 seconds
to process a video, the post comes back in state `publishing` and PlanVortex finishes it by itself
within 10 minutes. The server told integrators to wait; the MCP told the model the opposite.

### Fixed

- **`update_publication` on a post in state `publishing`** answered "Create a new post instead",
  which for a video Instagram was still processing meant publishing it twice. It now says the post
  has not failed, that PlanVortex will publish it by itself, and not to create it again or retry
  it. A post that has really gone out (`sended`) still gets the old advice.
- **Error 921 from the server** was always explained as "this post has already gone out". When
  its `data.state` is `publishing` it now says the network is still processing the video, and to
  wait.

### Changed

- `create_publication`, `retry_publication` and `get_publication` add a paragraph when the post is
  waiting on the network (`pending_publish`): it is not a failure, when to check again, and the
  latest moment PlanVortex will keep waiting.
- `retry_publication` says it is for failed posts only, and that on Instagram error 999 (the
  network ran out of time) is worth retrying while 998 (it rejected the file) is not, until the
  file changes.

## [0.9.0] — 2026-10-02

**WhatsApp templates go out as templates.** `send_message` sent a template as free text with its
name beside it and no language, so outside the 24-hour window Meta refused it: the one case
templates exist for. It also shows what the AI generated in a publication or an uploaded file.

### Fixed

- **`send_message` with a WhatsApp template.** It now sends a real `template_message`, with
  `template_language` (required with `template_name`: the code the template was approved in, such
  as `es` or `en_US`) and `template_parameters` for the body variables, in order. `text` is no
  longer required when a template is sent; passing neither, or `template_parameters` without a
  template, is refused before calling the API.

### Changed

- **`get_publication` and `upload_media` say what the AI generated.** A publication shows its
  `ai_generated` (`text`, `image`) and every file generated by a model shows the provider, the
  model and the plan it came from. Nothing is shown when nothing is AI: two `false` would read as
  if somebody had checked. It lets the model remind the user that, if an AI image could pass for
  real, labelling it for the audience is theirs to do (Article 50(4) of the EU AI Act).
- Depends on `planvortex@^0.14.0`, the release that types `ai_generated`.

## [0.8.0] — 2026-09-29

**A connected shop becomes a source for the AI planner.** `from_catalog` could already write a week
from a Meta catalogue; now it can write it from a WooCommerce store connected to PlanVortex, with the
store's own names, prices, pictures and product pages. A model that does not know which products
the shop has can only invent their ids, so the new read tool exists to hand them over.

### Added

- **`list_store_products`**, a read tool, listed with or without `PLANVORTEX_MCP_ALLOW_AI`. Without
  `id_integration` it answers with the organization's connected shops (a Drive or a feed never
  shows up: which providers are shops comes from the provider catalogue, not from a list in this
  server). With it, one page of that shop's products, read live: `search` instead of walking the
  catalogue, `next_cursor` passed back exactly as given, out-of-stock products marked as not
  choosable, and the exact shape to pass to `create_ai_plan`. It gives names, prices and
  availability, never descriptions: that is enough to choose, and the server reads the rest when it
  generates.
- **`source.id_integration_catalog` on `create_ai_plan`**, exclusive with `id_account_catalog`.
  Both at once, or neither, is refused before calling the API, with what to do instead.
- **`unsupported_networks` in `get_planner_templates`**, and a line in `create_ai_plan` that says
  to leave those accounts out: a YouTube account does not fit `from_images` or `from_catalog`.
- **Advice for the shop's errors**, which used to share one sentence ("a person has to repair it in
  the panel") that was wrong for half of them: 2212 is a firewall in front of the shop and no
  reconnection fixes it, 2213 is the shop's hosting and may pass, 2219 is a shop connected moments
  ago that is still being checked, and 2207, 2208, 2209 and 2211 each say what they are.
- **Advice for 2120**, the plan refused because an account does not fit the template: it names the
  accounts to drop, from the error itself, and says that nothing was charged.

### Changed

- **`planvortex` goes to `^0.13.0`**, the release with `integrations.products`. Same `^0.x` trap as
  always: **publish `planvortex@0.13.0` first and refresh `package-lock.json` before tagging this
  one.**

## [0.7.0] — 2026-09-25

**A misspelled argument used to answer about a different organization, and nothing said so.** Every
tool takes `id_organization`; a call that said `organization_id` had that key silently dropped by
the schema, so the organization was resolved from `PLANVORTEX_ORGANIZATION_ID` instead — and the
answer that came back was complete, coherent, and about somebody else's accounts. There is no way
for a model to notice that. Found by exactly that mistake, made by a model.

### Changed

- **No tool accepts unknown arguments any more.** Input schemas are closed in the one place every
  tool goes through, so an unrecognised key is a validation error naming the key instead of a
  silent drop. The published JSON Schema now carries `additionalProperties: false`, so a client
  sees the rule too. A call that passed extra keys and appeared to work will now fail — which is
  the point, because appearing to work is what it did.
- **When the organization is not given, the answer says which one was used.** Only in the case
  where it can mislead: the default coming from `PLANVORTEX_ORGANIZATION_ID`. With a single
  organization there is nothing to disambiguate, and with several and no default the server already
  asks for the id. The note costs no extra API call.

## [0.6.0] — 2026-09-24

**Pinterest reaches the server, and it is the first network where choosing the account does not
choose where the post comes out: every pin goes to a board.** A model that does not know that
publishes, reads "created", and reports a pin that never goes out — the server does not reject a
pin without a board, it saves it with error 987. Everything below exists so a model gets it right
from the tool descriptions alone.

### Added

- **`list_destinations`**, a read tool: the boards of a connected Pinterest account, and with
  `id_destination` one board's sections. Its answer says to pass the **id**, not the name, and a
  secret board comes back marked `SECRET`, because a pin there is seen by nobody else.
- **`destination_id`, `destination_section_id` and `link` on `create_publication`**, and
  `destination_id` and `link` on `update_publication`, which is also how a pin saved with the 987
  gets fixed. The description of `create_publication` names the three things a pin needs that no
  other network asks for: a board, an image or a video, and the URL in `link` rather than in the text.
- **They are checked before calling the API**, against `GET /social_capabilities` and not a list
  of ours: a Pinterest post without a board, a board passed by name, or a `link` on a network that
  has no such field (where the server would delete it without a word) all come back as an error
  that says what to do.
- **`destinations` and `options.link` on `create_ai_plan`.** A plan with a Pinterest account needs
  that account's board (2118), and one that would leave pins without an image is refused (2119).
- **Advice for Pinterest's errors**: 987 (no board) and 993 (a board of another account) send the
  model to `list_destinations`, 992 says the network has no destinations, 988 says a personal
  account has no analytics, and **991 is transient** — Pinterest throttling PlanVortex's
  application — so the model waits instead of rewriting the post.
- `get_social_capabilities` gains the `destinations` and `link` columns.

### Changed

- **`planvortex` goes to `^0.12.0`**, the release with the board methods. Same `^0.x` trap as
  always: **publish `planvortex@0.12.0` first and refresh `package-lock.json` before tagging this
  one.**
- The comment tools say that **Pinterest has no comments** to read — its API does not expose
  them — so a model does not read an empty inbox as a delay and retry.
- The instructions list the fourteen networks and give Pinterest a paragraph of its own. The
  package, registry and bundle descriptions no longer count networks: the number went stale with
  every new one.

### Fixed

- **A Pinterest title was counted in graphemes**, so `create_publication` let through titles the
  server rejects with 995: Pinterest counts the title in code points, and a family emoji is one
  grapheme and up to seven code points. The description is counted in UTF-16 units, as the server
  does.

## [0.5.0] — 2026-09-17

**A model can now answer «which of my AI plans worked?» without stitching it together by hand.**

### Added

- **`get_ai_plan_results`**, a read tool, so it is listed with or without
  `PLANVORTEX_MCP_ALLOW_AI`. It returns what every plan achieved with what it published, and the
  aggregate per template. Three sentences in its answer are there because a model gets each of them
  wrong without being told:
    - **`ranked: false` is not a bad plan**, it is a plan with too few measured posts to compare.
      Plans are ranked by interactions per _measured_ post — the total would just reward the plans
      with more accounts — and only those with at least three measured posts compete.
    - **`maturing: true` means the numbers are still moving**, so comparing that plan with last
      month's is unfair to the new one.
    - **A missing metric is not a zero**, as in every other number this server returns.
    - **Being first is not being good.** Every plan carries `vs_your_average` — its interactions per
      post over the organization's own posts on the same networks, where `1x` is the usual level —
      and the note says the first plan in the ranking can still be below `1x`.

        The range filters on the **week the plan published in**, not on when it was created, and the
        empty answer says so: otherwise a plan created today for next week reads as a plan that did
        nothing.

### Changed

- **`planvortex` goes to `^0.11.0`**, the release that adds `aiPlans.results()`. It is the same
  `^0.x` trap 0.4.0 described: `^0.10.0` would never pick it up on its own. **Publish
  `planvortex@0.11.0` first and refresh `package-lock.json` before tagging this one** — until then
  the lock still pins 0.10.0, which has no such method.

## [0.4.0] — 2026-09-13

**Slack is the thirteenth network, and it arrives with the same shape of bug 0.3.0 shipped to fix:
a `^0.x` pin that cannot catch up on its own.**

npm reads `^0.9.0` on a 0.x package as `>=0.9.0 <0.10.0`, so every install would have kept pulling
0.9.0 while 0.10.0 sat published — and 0.10.0 is the release that widens the publication family to
**986**, which is where Slack's own codes live. Without the bump, every Slack failure reached the
model with no family and therefore the generic advice.

### Fixed

- **Slack's 980 no longer tells a model to rewrite the post.** With the family corrected, 980-986
  land in the publication range, whose default guidance is "this is a problem with the post, fix
  the text or the media". For 980 — **the commonest error on that network**: the PlanVortex app is
  not in the channel — that is exactly backwards. Nothing about the post is wrong, retrying with a
  different text fails identically, and what unblocks it is a **person** typing
  `/invite @PlanVortex` inside the channel, which on a private one is the only way at all because
  Slack has no API for an app to join one. 985 (the channel is archived or gone) gets its own
  advice for the same reason, and **984** — Slack's 429 with the retry window exhausted — now goes
  through the rate-brake path with 978, 979 and 545, because it is transient and the generic
  advice would have had the model rewriting a post that was fine. Two tests pin the sentences.

### Changed

- `planvortex` moves from `^0.9.0` to `^0.10.0`.
- **The network count, in the six places it is written by hand**: `package.json`,
  `manifest.json` (both `description` and `long_description`, which is what the Claude Desktop
  directory shows), `server.json`, `README.md` and the `INSTRUCTIONS` the MCP client reads before
  anything else. Twelve networks became thirteen, and eleven that publish became twelve.
- **The tool descriptions that enumerate networks where the capability is uneven**, because Slack
  is absent from most of them: `list_conversations` (it has no private messages — a bot cannot
  start a conversation), `get_comment_thread` and `get_social_capabilities` (it has no comment
  inbox at all), and the missing-metrics note on the stats tools, where Slack joins Telegram and
  Bluesky as a network with **no impressions and no reach anywhere** — and is the most extreme of
  the three, because reactions is the only metric it has.
- **`INSTRUCTIONS` now says what Slack is not.** It is a team channel, not an audience: it
  publishes, it reports reactions, and that is the whole of it. Each channel is a separate account.
  A model that assumes a thirteenth network behaves like the other twelve promises the user a
  comment inbox that does not exist.

## [0.3.0] — 2026-09-04

**The client library underneath was two versions behind, and `^0.7.0` could not have caught up on
its own.**

npm treats `^0.7.0` on a 0.x package as `>=0.7.0 <0.8.0`, so every install since 03-09 kept
pulling 0.7.0 while 0.8.0 sat published. What that cost was not features — it was error
classification. 0.8.0 widened the families this server leans on to tell a model what went wrong:
the publication range now reaches **979**, which is where the two rate brakes live (978, publishing
too fast on this account; 979, that network's daily cap), and 0.8.0 also added **545** (the plan's
API rate limit, a 429 with `Retry-After`), **546** (the email must be verified to create an app)
and **1308** (no more apps fit). Until now all of those arrived as a bare error with no family, so
the guidance handed to the model was generic exactly where it needed to be specific.

### Changed

- `planvortex` moves from `^0.7.0` to `^0.9.0`. Nothing in this server used the plan keys that
  0.9.0 removes (`users`, `artificial_inteligence`, `stats`, `whatsapp`), so there is no code
  change — only the error families and the corrected documentation that come with it.
- Every link to the developer site now points at `/en/developers` instead of `/developers`. The
  site only auto-detects language at its root, so the unprefixed path served Spanish to everyone
  arriving from npm or from the MCP registry — and always to crawlers, which send no
  `Accept-Language`.

## [0.2.0] — 2026-09-04

**PlanVortex writes the content, and until today the one surface built for agents was the only one
that could not ask it to.**

The server shipped twenty-five tools and not one of them reached the AI planner. The gap was easy to
miss because a prompt papered over it: `weekly_plan` walked the model through the accounts, the
calendar and the top posts, and then had the _model_ write the texts. That is a decent prompt and it
is also what any MCP server can do with no product behind it. The one thing PlanVortex has that a
generic tool does not — a planner that turns a theme, your own photos, an article or a connected
shop's catalogue into a week of posts — was not reachable from here at all.

It was left out on purpose, and the reason was good: creating a plan spends AI credits, and an agent
that retries in a loop is the worst possible caller for an endpoint that bills. The plan was to wait
for the protocol's own confirmation flow (elicitation, redesigned in the 2026-07-28 spec) and let
the server ask before spending. Almost no client implements it yet, so waiting meant waiting
indefinitely.

The way out was noticing that the reason covers `create`, not reading. **The three read tools are
always there; creating is switched on by a person, once, in the configuration file.** That is the
same confirmation elicitation would ask for, moved to a place that exists today — and because the
switch acts at registration, with it off `create_ai_plan` is not in `tools/list` at all, so nothing
can call it.

### Added

- **`get_planner_templates`** — the five templates (`standard`, `from_images`, `from_text`,
  `from_catalog`, `campaign`) with what each one costs, which options it accepts and how many source
  items it takes. Read, never remembered: these are prices, and the one number that changes a user's
  mind is that a template which does not generate images costs a fraction — a week of 7 posts with a
  picture each is 519 credits on `standard` and 48 on `from_images`.
- **`list_ai_plans`** and **`get_ai_plan`** — the plans and their state. `get_ai_plan` is what you
  poll after creating one, and it hands back the **ids** of the drafts rather than a count, because
  a count is two posts the model cannot open.
- **`create_ai_plan`**, behind `PLANVORTEX_MCP_ALLOW_AI=1`. It does not return posts: it queues the
  plan and returns the budget that was approved, and generation takes minutes.
- **`PLANVORTEX_MCP_ALLOW_AI`**, in `server.json`, the README and `--help`.
- `Context.resolveClient()`. The AI plan routes hang off **two** identifiers
  (`/clients/:id/organizations/:id/ai_plans`) and are the only ones in this server that do. Asking
  the model for an `id_client` it has no way to know is asking it to invent one, so it is resolved
  from the same `/clients_organizations` call that already resolves the organization — no extra
  request. A child organization is not in that map (it only carries root ones), so with a single
  client it uses that one instead of claiming the organization does not exist.

### Changed

- **The `weekly_plan` prompt offers the planner before writing anything itself.** It used to
  walk the model through the calendar and then have the MODEL write the texts, which is what
  any MCP server can do with no product behind it. It now shows what a plan can be generated
  from and what it costs, and only falls back to writing them by hand if the user prefers.
- The server `INSTRUCTIONS` now say PlanVortex writes the content, that it costs credits and that
  what comes out are drafts. It is the first thing a model reads, and the AI was absent from it.
- Twenty-eight tools by default, twenty-nine with the AI switch, nineteen under
  `PLANVORTEX_MCP_READ_ONLY`.
- **`PLANVORTEX_MCP_READ_ONLY` wins over `PLANVORTEX_MCP_ALLOW_AI`.** A server declared read-only
  does not create plans, whatever else is switched on.

### Fixed

- **The first message a new user reads no longer sends them to pay for something they already
  have.** `CREDENTIALS_HELP` said "apps are part of the Custom plan", which was true until
  02-09-2026, when `requireCustomPlan` came off the app routes and every plan got apps — 1 on Free,
  2 on Basic, 5 on Pro, 10 on Custom. It is what a person sees when they start the server with no
  credentials, so of all the places to be a plan behind, it was the worst one. Same sentence
  corrected in the README, `server.json` and `manifest.json`; a test now asserts it does not come
  back.

### What is deliberately still missing

- **`validate_ai_plan`.** Validating turns the whole generated week into scheduled posts in one
  call, which is exactly the multiplier the original decision was worried about. What a plan
  produces are ordinary drafts, so an agent that wants to schedule one already has
  `update_publication` — one post at a time, with a person reading each text.
- **Deleting or cancelling a plan.** This server still deletes nothing.

## [0.1.6] — 2026-09-03

**Publications are unlimited**, and until today this server was the last place still telling agents
otherwise.

That is worse here than in a typed library. A wrong type stops a build; a wrong sentence in a tool
description is read by a model that then decides not to schedule the user's week. `get_plan_use`
printed a `publications` row whose `limit` had quietly become `undefined` — and `asLines` drops
`undefined`, so the model saw a counter climbing towards a ceiling nobody named.

### Changed

- `get_plan_use` reports `publications_this_month` with an explicit `unlimited` limit, and its
  description says so twice: publications have no ceiling, and what can stop a batch is rate.
- **The two rate brakes now get their own advice.** Errors 978 (too fast on this account) and 979
  (that network's daily cap) are the only things that can stop a batch now, and both are
  transient — the one thing the generic advice got backwards, since it told the model to fix the
  post and call again. They are handled before the error family is even looked at, because they
  were born above 960 and arrive unclassified with the published `planvortex`.
- Error **924** (the monthly plan quota) is gone from the advice: the server retired it on
  02-09-2026. **926**, the per-account safety net, stays and now says it is not something the user
  fixes by paying more.
- The `weekly_plan` prompt no longer tells the model to check there is room in the plan before
  proposing posts.
- **The API's own rate limit (545) is answered as what it is.** The public API is on every plan now,
  free included, and it comes with a per-plan ceiling — so this server, which authenticates as an
  app, can meet it on any tool. It lands in the `auth` family, whose advice talks about checking
  credentials; a freshly minted token would hit it exactly the same. It is handled with the other
  rate brakes instead: transient, wait what `Retry-After` says, do not retry in a loop.

## [0.1.5] — 2026-09-02

The release that says twelve. Threads landed in the backend and this server never noticed, because
nothing in it enumerates networks: `social_network` travels as a plain string and `SocialNetwork` in
the library is an open enum, so every tool worked with a Threads account from day one while every
sentence a person or a directory reads still said eleven.

### Changed

- **Threads is in the network list**, in the six places that are prose and no test watches: the
  `INSTRUCTIONS` the MCP client hands the model, the README, `package.json`, `server.json` and
  `manifest.json` (`description` **and** `long_description`).
- **The two tool descriptions that enumerate capabilities**, which is where being out of date
  actually misleads the model: `list_conversations` now says Threads has no private messages
  (it does not: a Threads account has no inbox), and the comment-actions note counts it among the
  networks that cannot delete somebody else's reply.
- **`planvortex` bumped to `^0.7.0`**, the first version whose types know the twelfth network. The
  caret on a `0.x` version does not cross a minor, so this had to be explicit.

## [0.1.4] — 2026-09-02

The release that made the server visible to a directory, and the trail that led there started with a
listing that read `Container exited with code 1 before responding to ping`.

### Fixed

- **The Docker image never served anything, in any mode.** Its `ENTRYPOINT` ran `dist/index.js`,
  which only _exports_ — the `bin` is `dist/cli.js` — so the container started, exited with code 0
  in silence and never spoke a word of MCP. That is the failure the two-file split
  (`index.ts`/`cli.ts`) exists to warn about, and it went unnoticed because nothing ran the image.

- **The `.mcpb` bundle had the same bug, and had never worked either.** `manifest.json` declared
  `dist/index.js` as its entry point, so Claude Desktop installed the bundle with a double click and
  started a process that exited with code 0 in silence — the server simply never appeared. It is the
  same file as the Dockerfile's, found the same way: by running what the manifest says instead of
  reading it.

- **The image now speaks stdio by default.** It was pinned to `--http --host 0.0.0.0`, which is not
  what a container of an MCP server is for: a client starts one with `docker run -i` and a
  directory (Glama, Smithery) builds the Dockerfile, runs the image and asks for `tools/list` — and
  neither of those speaks HTTP. The `--http` mode is unchanged and now an argument behind the
  image: `docker run ... planvortex-mcp --http --host 0.0.0.0`.

- **Missing credentials no longer kill the process over stdio.** `PLANVORTEX_CLIENT_ID` and
  `PLANVORTEX_CLIENT_SECRET` were required to boot, so a directory introspecting the server with no
  environment at all got `Container exited with code 1 before responding to ping` and the listing
  stayed empty. The server now starts, lists its 25 tools, and fails on the first tool that reaches
  PlanVortex with the same message it used to print — which is also a better deal for whoever
  misconfigures it in an MCP client: that message now arrives _in the conversation_ instead of
  dying in a log behind "server disconnected". It still goes to `stderr` at startup, and no client
  is built without credentials. In `--http` the process still refuses to start: that is a
  deployment, and one that answers `200` while every tool fails is worse than one that does not
  come up.

### Added

- **`scripts/introspect.mjs`, and CI now runs the Docker image.** All three bugs above shared one
  cause: the four test layers exercise the server, and nothing ever ran the image or the binary over
  a real stdio pipe. The script takes any command — `node dist/cli.js`, `docker run -i --rm <image>`
  — and performs the handshake a directory performs: `initialize`, the three listings, and a tool
  call. CI builds the Dockerfile and runs it against the image, plus the `--http` mode inside the
  container, which had never been exercised either, and it runs whatever command `manifest.json`
  declares — checking on the way that `entry_point` and `mcp_config.args` still name the same file.
  The old check that asserted the server _refuses_ to start without credentials is now the opposite
  check, for the reason above.

## [0.1.3] — 2026-09-01

### Fixed

- **Four families of API error were explained to the model with advice that could not be followed.**
  All of them came out of running the layer 3 suite against a real PlanVortex for the first time.

    The error catalogue groups codes by range, and a range is not a diagnosis. Error **516**
    ("this needs a paid plan") lives in the 500-544 block, which the library calls `auth`, so the
    server answered "your credentials were rejected, check `PLANVORTEX_CLIENT_ID` and
    `PLANVORTEX_CLIENT_SECRET`" — with perfect credentials, sending whoever read it to inspect a
    configuration file that was fine. The same block also holds **511**, **515**, **517** and
    **542** (the Custom plan), plus **512** and **519**, which are not credentials either: they are
    things an app cannot do with any credentials, and now point at `create_connect_link`.

    Error **917** ("that publication does not exist") sat in the publication range and came back as
    "this is a problem with the post itself, fix the text or the media" — there is no text to fix
    when the id is wrong. **921**, **924** and **926** were misfiled the same way.

    And **1502** ("this network has no direct messages") was answered with Meta's 24-hour window
    rule, on a call that was not sending anything.

- **A post created with errors read as a post that had gone out.** The server stores a publication
  that does not validate — no title on YouTube, a broken account — with state `withErrors` and the
  reasons inside, and answers `200`. `create_publication` showed `state: withErrors, errors: 2`
  and nothing else, so the model had to call `get_publication` to find out why, or concluded the
  post was published. It now lists the reasons and says plainly that nothing was sent.

### Added

- **Layer 4 (tool choice) is now a script, not a manual pass**: `node scripts/choice-eval.mjs` runs
  the twelve cases of `test/choice.md` through a headless Claude Code with this server as its only
  MCP, and reports which tool each case actually picked. It does not run in CI — it needs a model and
  a stack — and it finds Claude Code inside the VS Code extension, so there is nothing to install.
  A flag it does not recognise stops it: the default run starts twelve models, so a typo must not
  be the thing that pays for them.

### Changed

- `list_comments` no longer prints the untrusted-content warning when the inbox is empty. There is
  no third-party text to mark, and the warning is fifty words the model pays to read.

## [0.1.2] — 2026-08-31

### Fixed

- **`server.json` was written against an obsolete schema, so the listing in the official MCP
  registry failed silently on every release.** The registry job carries `continue-on-error` by
  design — it is in preview and must not fail a release already on npm — so the run stayed green and
  the server never appeared anywhere.

    The trap is that the old schema (`2025-07-09`) is still published and still downloads fine, so a
    validator pointed at it goes green while the live API answers `422`. Between that revision and the
    current one (`2025-12-11`) the field names changed from `snake_case` to `camelCase`.

    `npm run check:registry` now asks the registry which schema it is actually stamping on its own
    entries before validating against it. Nothing here changes the published package.

- **The package described itself as covering ten social networks when it covers eleven.** That
  sentence is the one npmjs.com prints under the package name, and it was the only place still
  saying ten — `server.json`, `manifest.json`, the README and the server's own instructions
  all said eleven. Telegram was the network missing from the count.

## [0.1.1] — 2026-08-31

### Fixed

- **The server did not start when its path contained a space, an accent or a `~`, and never started
  on Linux or macOS when launched through `npx`.** It exited with code 0 and printed nothing, which
  is the worst possible failure: the MCP client just showed a server that would not connect, with no
  error to search for.

    The bin and the package exports lived in the same file, so it had to guess whether it had been
    executed or imported by comparing `process.argv[1]` with `import.meta.url`. That comparison cannot
    work: `import.meta.url` is a URL, so a space travels as `%20` and `é` as `%C3%A9`, and npm installs
    the bin as a symlink on Linux and macOS, where the two values point at different files by design.

    The bin is now its own entry point (`dist/cli.js`) that simply runs, with nothing to guess. CI
    packs the tarball, installs it into a directory with a space in the name and runs it through the
    bin, which is how a user actually starts it.

## [0.1.0] — 2026-08-31

### Added

- First release. Twenty-five tools over the PlanVortex API, three prompts and four catalog
  resources, on the MCP TypeScript SDK v2 (`@modelcontextprotocol/server` 2.0.0), which speaks the
  2026-07-28 revision and the 2025 one at the same time.
- **stdio by default, `--http` for a self-hosted deployment.** The HTTP mode binds to `127.0.0.1`
  unless `PLANVORTEX_MCP_AUTH_TOKEN` is set, validates `Origin`, and never forwards a request token
  to PlanVortex.
- **`PLANVORTEX_MCP_READ_ONLY`** removes the nine write tools from the listing entirely, for giving
  an unsupervised agent read access and nothing else.
- Built on [`planvortex`](https://www.npmjs.com/package/planvortex) 0.4: the server speaks no HTTP
  of its own, so the error catalogue, the token cache, the multipart upload and the pagination are
  the library's and are not reimplemented here.

### Security

- **No tool deletes anything** — not a post, an account, a contact or a comment. This server reads
  text written by strangers while holding tools that publish under the user's brand, so the blast
  radius of a successful prompt injection is kept to something a person can see and undo.
- Every comment, review and incoming message is delimited and labelled as untrusted before it
  reaches the model, and never enters a tool description or a cached resource.
- Credentials come from the environment and are never accepted as a tool argument.
- `upload_media` reads local files only from `PLANVORTEX_MCP_UPLOAD_DIRS` (empty by default) and
  refuses URLs that resolve to private addresses.
- A shared token bucket caps all outbound traffic, so a model in a loop cannot flood the API.

## [0.0.1] — 2026-08-31

Name reservation, published by hand so that npm trusted publishing could be configured against an
existing package. Not intended for use.

[0.1.4]: https://github.com/taliasoftworks/PlanVortexMCP/releases/tag/v0.1.4
[0.1.3]: https://github.com/taliasoftworks/PlanVortexMCP/releases/tag/v0.1.3
[0.1.2]: https://github.com/taliasoftworks/PlanVortexMCP/releases/tag/v0.1.2
[0.1.1]: https://github.com/taliasoftworks/PlanVortexMCP/releases/tag/v0.1.1
[0.1.0]: https://github.com/taliasoftworks/PlanVortexMCP/releases/tag/v0.1.0
