# Global architecture — **it lives in ServersInfo, not here**

This file is a shortcut. The real blueprint — stack decisions, port registry, auth,
AI engine, publishing on the Pi, new-app checklist and lessons learned — lives in
**one place only**:

📄 **[ARQUITECTURA-GLOBAL.md](https://github.com/luisrioja/ServersInfo/blob/main/ARQUITECTURA-GLOBAL.md)** · repo `luisrioja/ServersInfo` (**private**)

On the development machine, with the sibling repos in `~/Documents/Github`:

```
../ServersInfo/ARQUITECTURA-GLOBAL.md
```

**Do not copy the content back into this file.** Until September 2026 every repo
carried its own copy and none of them was current: six divergent versions of the same
document, each holding a piece of the truth the others were missing. Blueprint changes
go into ServersInfo.

There is a second reason here: **this repository is public**, and the blueprint carries
LAN addresses, internal hostnames and the owner's email. That is why the copy used to
be `.gitignore`d — it never reached GitHub. A stub does not need hiding, so the ignore
rule is gone and this file is tracked like any other.

What is specific to WidgetsHub — port, path, unit, secrets, deviations — does live
here, in [`DEPLOY.md`](DEPLOY.md).

**Which file to edit when something changes:**
[ACTUALIZAR-DOCS.md](https://github.com/luisrioja/ServersInfo/blob/main/ACTUALIZAR-DOCS.md) — the blueprint is edited in
ServersInfo, this app's `DEPLOY.md` is edited here, and nothing is edited twice.
