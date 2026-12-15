# Box Drive test (Phase 0)

Flowbook saves workbooks straight back to the file you opened. This test confirms that works inside the **Box Drive** folder on **Mac and Windows**, in **Chrome and Edge**.

It takes about 15 minutes per computer. Use a **test folder** in Box and test file names, not real client files.

## Before you start

- Box Drive is installed and signed in.
  - On Mac, the Box folder is in the Finder sidebar. Its real location is `~/Library/CloudStorage/Box-Box`.
  - On Windows, it's `C:\Users\<you>\Box`.
- Create a folder in Box called `Flowbook test`.
- Open Flowbook at **https://devinchaloux.github.io/flowbook/** in Chrome. Repeat the tests in Edge if you can.

## Tests

| #   | Steps                                                                                                                                                                                                                                                      | Expected result                                                                                                                                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Click **New**. Set the title to `Box test`. Add two steps. Click **Save as…**. Go to the Box `Flowbook test` folder and save.                                                                                                                              | The file saves. The top bar shows "Saved" and a time. After Box syncs, the file appears in Box on the web.                                                                            |
| 2   | Add another step and press **Ctrl+S** (Windows) or **Cmd+S** (Mac).                                                                                                                                                                                        | "Saved" with a new time. In Box on the web, the file's **version history** shows a new version. Note any stray files Box creates (for example a `.crswap` file or a "conflict" copy). |
| 3   | Close the tab. Open Flowbook again. Click the file under **Recent files** and allow access when Chrome asks.                                                                                                                                               | The workbook opens with all three steps.                                                                                                                                              |
| 4   | In Box on the web, upload `samples/example.flowbook` from this repository into the test folder. Make sure it shows as **online-only** in Box Drive (not downloaded yet). In Flowbook, click **Open…** and choose it.                                       | It opens with two sheets ("Inbound lead routing" and "SMB nurture").                                                                                                                  |
| 5   | Open the same file on two computers (or with a teammate). On computer A, add a step and save. Wait until Box has synced that change to computer B (the modified time in Finder or File Explorer updates). On computer B, make a different change and save. | Computer B shows **"This file changed after you opened it"**. Nothing is overwritten until B picks an option.                                                                         |
| 6   | Open a file and leave it untouched for 5 minutes. Then add a step and save.                                                                                                                                                                                | Saves normally, with **no** "file changed" warning.                                                                                                                                   |
| 7   | _Optional:_ open Flowbook in Safari or Firefox.                                                                                                                                                                                                            | A yellow banner says this browser can't save back to the same file, and **Save** downloads a copy.                                                                                    |

## Reporting results

For each computer and browser:

1. Note which tests passed and which failed, plus any error message on screen.
2. Open **Diagnostics** at the bottom of the page, click **Copy diagnostics**, and paste the result into the issue or chat.
   - Diagnostics include file names, times and errors, but no workbook content.

### Results

| Computer | Browser | 1   | 2   | 3   | 4   | 5   | 6   | Notes |
| -------- | ------- | --- | --- | --- | --- | --- | --- | ----- |
| Mac      | Chrome  |     |     |     |     |     |     |       |
| Mac      | Edge    |     |     |     |     |     |     |       |
| Windows  | Chrome  |     |     |     |     |     |     |       |
| Windows  | Edge    |     |     |     |     |     |     |       |

## What we already know

- **Mac folder access:** Chrome blocks web apps from `~/Library` on Mac, but it makes an exception for `~/Library/CloudStorage`, where Box Drive keeps files on current macOS. This is in Chromium's source code (`chrome_file_system_access_permission_context.cc`).
  - If Chrome says the folder "contains system files", that exception isn't working for your setup. Note the Chrome version and the folder path.
- **Box updating timestamps:** Flowbook compares file **content**, not just the modified time, before saving. If Box only touches the timestamp while syncing, you won't see a false "file changed" warning.
- **Automated tests:** the open, save, changed-file and recent-files flows pass in Chromium. Those tests use the browser's private storage in place of Box, so the tests above are still needed.
