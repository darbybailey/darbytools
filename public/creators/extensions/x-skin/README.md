# DarbyTools X Skin — 0.1.0

A Chrome Manifest V3 extension for your choice of colors, post-text size, line spacing, right-sidebar visibility and reduced motion on `https://x.com/`.

## Install yourself

1. Download and unzip `DarbyTools_X_Skin.zip`.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode**, choose **Load unpacked**, and select the extracted `DarbyTools_X_Skin` folder containing `manifest.json`.
4. Open or reload an x.com tab. Open **X Skin** from Chrome's Extensions menu to set the palette and options.

The extension is source-distributed for local installation; it is not listed in the Chrome Web Store. DarbyTools does not install it for you. You can disable it in its popup or remove it through Chrome's Extensions page. Turning it off removes its document attributes and style variables; refreshing after removal also clears the styles.

## What it accesses

- The only declared API permission is `storage`. Settings use `chrome.storage.local`, not account sync.
- The content script matches only `https://x.com/*`, in the top frame and isolated extension world.
- It sets cosmetic CSS variables and fixed data attributes on the document root. It does not read post text, DMs, cookies, passwords, account data or browsing history.
- No network requests, remote scripts, analytics, posting, following, scraping or automation are implemented.
- The optional sidebar and view-count hiding is visual only. It does not change X's feed or account settings.

## Verification and limits

Local automated tests cover manifest scope, settings validation, storage updates, reset/disable behavior, state races and packaging. A synthetic document verifies root-attribute updates; static checks verify that every cosmetic selector requires explicit enablement. A manual authenticated X session has not been tested; X may rename its DOM selectors, and some surfaces may retain their original styling. No claims about platform endorsement or complete UI coverage are made.

## Primary implementation references

- https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts
- https://developer.chrome.com/docs/extensions/reference/api/storage
- https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked

© 2026 Pip Projects Inc. X is a third-party service. This extension is independent of X.
