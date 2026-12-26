---
name: liveyet
description: Check that a Roblox feature works in published games before using it. Use when writing Luau or building in Roblox Studio with a new class, property or API, and before publishing.
---
# LiveYet

Roblox ships features to Studio months before they work in published games. A test in Studio passes, then players see nothing. Your own knowledge of what is live is out of date, so check.

## Before you use a new Roblox feature
Run `npx github:TheLegend92782/liveyet <name>`, for example `npx github:TheLegend92782/liveyet UIBlur`.

- **YES**: use it.
- **NOT YET**: do not use it in a published game. Use the replacement the card gives you, and tell the user in one line why.
- **Not on the list**: this does not mean it is live. Look for the Roblox announcement, or tell the user you could not confirm it.

## Before publishing
Run `npx github:TheLegend92782/liveyet check <scripts folder or place file>`.

- Exit code 0: nothing on the list was found. 1: something is not live. 2: a file could not be read, or nothing was checked.
- A clean result covers only the features on the list. The output names the ones it can't find, so check those by hand and never tell the user "everything is live".
- Lines marked "maybe" need a look at the code.
- Do not hide a result with `--allow` unless the user says so.
