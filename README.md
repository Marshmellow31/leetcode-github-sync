# LeetCode GitHub Sync

A lightweight **Manifest V3 Chrome Extension** that lets you sign in with GitHub and automatically commits every **Accepted** LeetCode submission to your repository — so every problem you solve counts on your GitHub contribution graph.

Inspired by [LeetSync](https://github.com/LeetSync/LeetSync).

---

## Features

- **Sign in via GitHub (Zero Backend Needed)**
  - **GitHub OAuth (Device Flow):** Sign in securely without any server or `client_secret` — the background service worker finishes polling even if you close the popup.
  - **Quick Personal Access Token (10s setup):** Paste a classic GitHub token (`repo`, `read:user`, `user:email`) for instant setup.
- **Counts on Your GitHub Contribution Graph**
  - Resolves your primary verified GitHub email (or `id+login@users.noreply.github.com`) and commits directly to your repository's default branch (`main` / `master`).
  - Creates **1 atomic commit** per solved problem containing both your solution file and `README.md`.
- **Automatic Submission Detection + Manual Sync**
  - Detects Accepted submissions automatically on `leetcode.com` (via `MAIN`-world `fetch`/`XMLHttpRequest` interception + `webRequest` fallback + LeetCode GraphQL enrichment).
  - Shows a live toast notification on LeetCode with a direct link to the commit on GitHub.
  - Includes a **Sync Now** button in the popup whenever you open an existing `/problems/.../submissions/<id>/` page.
- **Clean Repository Organization**
  - **Flat:** `0001-two-sum/0001-two-sum.py` + `0001-two-sum/README.md`
  - **By Difficulty:** `Easy/0001-two-sum/0001-two-sum.py` + `Easy/0001-two-sum/README.md`
  - Optional `README.md` toggle and auto-sync pause/resume toggle.

---

## Installation

### Option 1: Quick Install (Recommended — No Node.js Required)

1. Download **`leetcode-github-sync-v1.0.1.zip`** from the [Latest Release](https://github.com/Marshmellow31/leetcode-github-sync/releases/latest).
2. Unzip the downloaded file into a folder on your computer.
3. Open Chrome (or Brave / Edge / Arc) and go to `chrome://extensions`.
4. Enable **Developer mode** (toggle in the top-right corner).
5. Click **Load unpacked** and select the unzipped folder.
6. Pin the **LeetCode GitHub Sync** icon to your toolbar.

### Option 2: Build from Source

Requires Node.js 20+ and npm.

```bash
git clone https://github.com/Marshmellow31/leetcode-github-sync.git
cd leetcode-github-sync
npm install
npm run build
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the generated `dist/` folder.

---

## Quick Setup (1 Minute)

1. Click the **LeetCode GitHub Sync** extension icon.
2. **Sign in to GitHub** using either option:
   - **Quick Token (10s — easiest):**
     1. Switch to the **Quick Token (10s)** tab and click **Generate GitHub Token with required scopes**.
     2. Click **Generate token** on GitHub, paste it into the extension, and click **Connect with Token**.
   - **GitHub OAuth (Device Flow):**
     1. Click **GitHub New OAuth App** in the popup helper.
     2. Set **Application name** to `LeetCode Sync`, and both **Homepage URL** and **Redirect URI** to `https://localhost`.
     3. Check **Enable Device Flow** and uncheck **Expire user access tokens**.
     4. Click **Register application**, copy the **Client ID**, paste it in the popup, and click **Login with GitHub**.
3. **Link a Repository:**
   - Create a new repository (e.g. `leetcode-solutions`, Public or Private) right inside the popup, or pick an existing repository.
4. **Solve & Submit on LeetCode:**
   - Open any problem on [leetcode.com](https://leetcode.com/problemset/) and click **Submit**. When it gets **Accepted**, a toast appears and your solution is committed to GitHub automatically.

> **Using a Private Repository?**
> Commits to private repositories only appear on your public GitHub contribution graph if **Include private contributions on my profile** is enabled in [GitHub Profile Settings](https://github.com/settings/profile).

---

## Example Output in Your GitHub Repository

```text
leetcode-solutions/
├── 0001-two-sum/
│   ├── 0001-two-sum.py
│   └── README.md
└── 0033-search-in-rotated-sorted-array/
    ├── 0033-search-in-rotated-sorted-array.cpp
    └── README.md
```

Each commit message includes your runtime and memory stats:
```text
Time: 0 ms (100.00%) | Memory: 15.09 MB (80.32%) - 33. Search in Rotated Sorted Array [LeetSync]
```

---

## Project Structure

```text
├── public/
│   ├── manifest.json                 # Chrome Manifest V3 definition
│   └── icons/                        # Extension icons (16, 48, 128)
├── scripts/
│   ├── build.mjs                     # esbuild bundler -> dist/
│   ├── package.mjs                   # Packages dist/ into release/*.zip
│   ├── generate-icons.mjs            # Generates PNG icons
│   └── run-tests.mjs                 # Bundles & runs Node unit tests
├── src/
│   ├── config.ts                     # Optional DEFAULT_OAUTH_CLIENT_ID for distributions
│   ├── background/service-worker.ts  # OAuth polling, webRequest fallback, GitHub sync queue
│   ├── content/leetcode-content.ts   # LeetCode enrichment & Shadow DOM toast UI
│   ├── injected/fetch-interceptor.ts # MAIN-world fetch & XHR submission interceptor
│   ├── popup/                        # Extension popup dashboard
│   ├── services/                     # GitHub OAuth/API & LeetCode GraphQL clients
│   ├── types/                        # Shared TypeScript types
│   └── utils/                        # Language mappings, formatters, chrome.storage helpers
└── tests/                            # Unit tests
```

---

## Development

```bash
npm run typecheck   # TypeScript type check (tsc --noEmit)
npm test            # Run unit tests
npm run build       # Build extension into dist/
npm run watch       # Rebuild automatically on file changes
npm run package     # Build and zip into release/leetcode-github-sync-v<version>.zip
```

> **Maintainer Tip:** If you distribute your own packaged build, you can set `DEFAULT_OAUTH_CLIENT_ID` in `src/config.ts` to your GitHub OAuth App's public Client ID so users get a single-click **Login with GitHub** experience without creating their own OAuth App.

## License

[MIT](LICENSE)
