# WidgetsHub

<!-- serversinfo:inicio · maintained by ServersInfo/scripts/enlazar-docs.sh — do not edit here -->
## ServersInfo: ALWAYS keep the original up to date

`luisrioja/ServersInfo` (private; locally `../ServersInfo/`) is the reference for every
app: the blueprint (`ARQUITECTURA-GLOBAL.md`), the machine inventory (`SERVERS.md`) and the
`DEPLOY.md` template. If it falls behind, the next project picks a port or a host from a
table that lies.

In the **same task** in which any of this changes in WidgetsHub, update the original too:

| Changes in WidgetsHub | Update in ServersInfo |
|---|---|
| Port, host, path, unit/container, domain or how it deploys | Port registry row (`ARQUITECTURA-GLOBAL.md` §2) **and** its card in `SERVERS.md` §3 (+ the host's section and the dated line at the end). Plus this repo's `DEPLOY.md` |
| New system dependency, secret or external service | Its card in `SERVERS.md` §3 |
| A trap that cost time | Lessons learned (`ARQUITECTURA-GLOBAL.md` §13), dated |
| Something every app should do | The blueprint — never the `ARQUITECTURA-GLOBAL.md` stub in this repo |

**Every new development** (a new app or a new feature): before calling it done, ask
whether a widget for it is wanted in WidgetsHub, and propose 2–4 concrete ideas (what it
shows, what you can do from it, which `/api/widget/*` route it needs). How it is built:
`ARQUITECTURA-GLOBAL.md` §18.

This repo is public: host addresses and emails go to `SERVERS.md`, never here.

When done, check and push:

```bash
cd ../ServersInfo
./scripts/enlazar-docs.sh ../WidgetsHub      # repeat until it prints no warnings
git add -A && git commit -m "docs: …" && git push
```

If WidgetsHub ever needs AI (OpenCode): `./scripts/enlazar-docs.sh --ia ../WidgetsHub` copies the
engine template (blueprint §5.7). Never hard-code model names.

Which file to edit in each case: `ACTUALIZAR-DOCS.md` in ServersInfo.
<!-- serversinfo:fin -->
