# Offline word data

- `en.txt.gz` and `ru.txt.gz`: Hermit Dave's [FrequencyWords 2018 word lists](https://github.com/hermitdave/FrequencyWords/tree/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018), generated from the [OpenSubtitles 2018 corpus](https://opus.nlpl.eu/OpenSubtitles2018.php). Upstream licenses the **data** under [CC BY-SA 4.0](CC-BY-SA-4.0.txt); no FrequencyWords code is included. Each file contains the entire 50,000-row list in upstream order, compressed with `gzip -n -9` with no changes to the uncompressed bytes. The predictor filters to the corresponding script and does not compare the two corpora's raw counts.
- `jargon.txt`: project-authored preferences (English on the first line, Russian on the second) for developer terms and Russian imperative forms. These are separate from the frequency lists.
- Word completion uses prose masking and n-gram backoff ideas from Ozan Dogrultan's [OpenCode Quill](https://github.com/ozandogrultan/opencode-quill/tree/7832965a20e0175f4c9981919fc36e8676349207), [MIT](Quill-MIT.txt). No upstream installer, package, history backfill, persistent model, shell mode, or typo replacement is used.

| Archive | Pinned upstream file | SHA-256 of uncompressed data |
| --- | --- | --- |
| `en.txt.gz` | [`en_50k.txt`](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/en/en_50k.txt) | `5351ff405b1126ef555791dd4d9798a48e3e9a501a9fc481a9da957752cfb458` |
| `ru.txt.gz` | [`ru_50k.txt`](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/ru/ru_50k.txt) | `6095f507cc167488ec66ada5a85ac50433503a08ad24a07c6eabdf54352c4e7f` |
