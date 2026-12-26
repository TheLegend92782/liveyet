# Add or fix a feature

One feature = one file in `features/`. You don't need to touch any code.

1. Find the Roblox post or docs page. It has to say if the feature is live.
2. Copy a file in `features/` that looks close and rename it. The file name and `id` must match.
3. Fill it in, then run `npm install` once and `npm test`. The test tells you what is wrong in plain words.
4. Open a pull request with the link to the Roblox post.

| Field | What goes in |
|---|---|
| `status` | `live` = works in published games. `studio` = only in Studio. `early` = only for people let into a program |
| `since` | the day it got that status |
| `summary` | what it does, one short sentence |
| `players` | what players see in a published game (needed when it is not live) |
| `instead` | what to use for now |
| `apis` | names people would search for |
| `detect` | how to find it in a game (see below) |
| `test` | code that must be `flags` (caught) and code that must be `ignores` (left alone) |
| `source`, `checked` | the Roblox link, and the day you read it |

## detect

```json
"detect": {
  "classes": ["UIBlur"],
  "members": [{ "name": "AlphaMode", "on": ["MaterialVariant"] }],
  "enums": ["CameraMode.Example"],
  "props": [{ "class": "MaterialVariant", "name": "AlphaMode", "equals": [0, 1, 2] }]
}
```

`classes` finds the object in place files and in `Instance.new`. `members` finds a property or method in scripts. Add `"maybe": true` if using it is only sometimes a problem. Add `"except": ["Opaque"]` for a value that is the default, so setting it is fine. `props` finds a saved value in a place file. For an enum, use the numbers from the Roblox docs and leave out the default, or every file will be flagged.

## Rules

- Write it in your own words. Don't paste from the Roblox post.
- No guessing. If the post doesn't say it is live, it isn't `live`.
- When a feature goes live, change `status`, `since` and `checked`, and drop `detect` and `players`.
