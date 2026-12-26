# LiveYet

**Is this Roblox feature live yet?** Many features work in Studio for months before they work in published games. LiveYet tells you which ones, and finds them in your game before your players do.

**[Try it in your browser](https://thelegend92782.github.io/liveyet/)**, nothing to install.

```
$ npx github:TheLegend92782/liveyet UIBlur

NOT YET  UIBlur  Studio only, since 2026-12-09
  Blurs everything behind a UI element, like frosted glass.
  In live games: No blur. Games using it cannot be published during the beta.
  Use for now: A half see-through dark frame, or BlurEffect in Lighting to blur the whole 3D world.
```

## Check your whole game

```
# scripts
npx github:TheLegend92782/liveyet check src

# a place file, scripts inside it too
npx github:TheLegend92782/liveyet check game.rbxl
```

It reads `.luau .lua .rbxl .rbxm .rbxlx .rbxmx`. Nothing is uploaded. The exit code is 1 when something is not live, so it can stop a release. You can also drop a file into the [web page](https://thelegend92782.github.io/liveyet/), it is read in your browser.

| Option | What it does |
|---|---|
| `--strict` | also fail on "maybe" matches |
| `--allow ui-blur` | skip a feature on purpose |
| `--json` | output for other tools |

## In GitHub Actions

```yaml
- uses: actions/checkout@v7
- uses: TheLegend92782/liveyet@main
  with: { path: src }
```

## With AI agents

AI models do not know what went live last month. Copy [`skills/liveyet`](skills/liveyet/SKILL.md) into `.claude/skills/` and the agent checks before it uses something new.

## What it can't do

- It only knows the features in [`features/`](features). A clean check is not proof that everything is live.
- A few features can only be looked up, because nothing in a script or file gives them away. `check` names them every time.
- Some settings are only found when a script uses them, not when they were clicked in Studio and saved in the place file.
- Scripts are read without running them. When it can't be sure, it says "maybe".
- Roblox can change a feature any day. Every card has a link and the day it was checked.

## Help out

Roblox announces something new almost every week, and each feature is one small JSON file. [Add one](CONTRIBUTING.md), it takes a few minutes.

MIT license. Not made by or connected to Roblox.
