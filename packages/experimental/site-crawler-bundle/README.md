# Site crawler

English | [中文](README.zh.md)

In **Collection rules**, choose a site and rule type. For HTML address pagination and JSON API pagination, put `{page}` in the URL template. For click pagination, enter the first list URL. For a detail rule, enter one representative detail URL and select software or game. Choose **Test extraction**, review the extracted values, and save. Collection tasks use the saved list and detail rules.
Collection rules can request a public HTTP or HTTPS API on a different domain from the site homepage. Relative links in JSON responses resolve against the final API URL.


Choose **Describe the issue and repair with AI** to explain missing or extra data, even after a successful test. The model gets bounded site samples, the draft, and the test feedback. The crawler verifies titles and URLs across two list pages, or a title and body on the detail page. A repair becomes a draft after verification and takes effect when saved.

Each browser run keeps its Crawlee session and request state in isolated temporary storage.

In **Settings → FTP settings**, add a card for each FTP or explicit FTPS server. Set its account and starting directory. **Test connection** shows whether the server accepted the login and could list the starting directory. **Browse files** shows file types, sizes and modification times. Open a folder by name or use the path above the list to return to an ancestor. Search by file or folder name within the open directory. Results start at 10 entries per page. **Reset** clears the search, and opening another directory starts on its first page. Filter the cards by keyword or protocol with **Search**. **Reset** restores the full list. The Host credential provider stores the saved connection and password.

All pagination modes accept a separate HTML first-page URL with its own selectors. From page two onward, API pagination reads JSON, address pagination reads HTML from the numbered template, and click pagination follows the next-page button from the configured list entry point.

## Collection results

New tasks enable an editable 300 MB size limit. The crawler combines `filesize` and `byteType` using 1,024-based units, includes the limit itself and skips unknown sizes. Older tasks keep their saved behavior. Optionally enable **Match YingYongBao apps** to require an exact Android package match and a download URL from the app's own store card. Both filters run before image and resource work. The crawler saves the matched APK under `<task storage directory>/<site>/apk/`, applies the size limit to the downloaded bytes, and checks for an Android manifest before collecting the article. Task details show its local path and software download URL. The original URL is available for sync mapping as `fields.downloadUrl`. Download failures remain retryable. Filtered entries retain basic metadata and a filter reason. Task details distinguish filtered items from collection and APK download failures. The detail URL is stored in `sourceUrl`.

Set the filters on a list, then choose **Search** to apply them together. Choose **Reset** to clear the filters and return to the first page of results. In the SQL editor, **Run query** executes the current statement and **Reset** restores and runs the default statement.

The **Task status** dropdown shows a count next to each status. The task progress bar counts processed detail pages. The body and image totals show the recorded results separately. Open **Details** to see each app name, package name, and collection error. Choose **Search** to apply the keyword, content status, and image status together. Select a body excerpt to open the formatted content.

Choose **Retry** on a failed or partially successful task in the task list. A retry skips detail pages already collected and queues failed image downloads again.

The AI rewrite list uses the collected detail title for SEO title and `seokeyword` for SEO keywords. Size includes the stored unit when available. Select a content excerpt to switch between rich text and HTML source. Hover over a shortened field in the list or details to read its full value. Use the copy button beside an app name, package name, or MD5 to copy the complete value.

Task details retain collection failures. An article is ready to rewrite when its original body was collected and all registered image downloads are complete. MySQL synchronization requires a completed, non-empty rewrite for each article.

Collected and rewritten bodies preview downloaded images from local storage. During MySQL synchronization, body image links use the target's **Image origin** and the file's path under `/uploadfile/`. The image server must serve the saved files at those paths. An article with a body image and no matching resource or target image origin fails synchronization with a reason in the sync log.

In **Data sync → New sync task**, optionally enable **Sync APK**, select an FTP server, open its destination folder and confirm **Use this folder**. Each eligible app must have a local APK. With an APK download prefix on the target database, uploads retain the local filename and APK mappings store JSON with the public URL and the collected app title. Without a prefix its SHA-256 digest names the uploaded file. Without a prefix, after upload, columns mapped to `resource:apk` (by default `downfiles`) receive its absolute FTP path. If the target already contains that software, the task updates its APK mappings and records the path in the sync log. With APK sync off, existing field mappings keep their previous values and the task makes no FTP transfer.

## Python export

Use **Python code** to edit a generated scraper or write a script from scratch. **Run Python** opens the **Run output** tab and runs the script against page samples. JSON output is indented separately for each page. A hand-written script must pass for the current source before it can be saved. The collector fetches the page and passes its body on stdin and the final URL as the last argument. A list script prints an array of titles and URLs. A detail script prints a JSON object with a title and content. Run an exported AI script with `python3 extract.py --page 2` or supply an offline response with `python3 extract.py --sample < page.txt`. HTML extraction requires `beautifulsoup4`, and click pagination also requires Python Playwright and its Chromium browser. In-app collection uses the saved extraction recipe for unedited AI-generated rules and the saved Python script for hand-written rules.

For a detail rule, choose **View content** next to `content` in **Run output** or the extraction preview to read the formatted body and its images in a scrollable dialog. Thumbnail and gallery images are returned in the separate `thumb` and `photos` fields.

## Model experience

Rule generation uses the configured crawler model route. It sends bounded JSON or HTML samples, optional user feedback, and validation errors. Generation and repair share a configurable 60-second default deadline with sample fetching and make at most two model requests. Saved rules run without model calls.
