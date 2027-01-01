# Haobo Zhang | 张皓博

[Home](https://zhanghb3.github.io/) · [Experience](https://zhanghb3.github.io/#experience) · [Publications](https://zhanghb3.github.io/#publications) · [Blog](https://zhanghb3.github.io/blog/)

I study robotics and dexterous manipulation. This repository hosts my academic homepage and a blog about what I’m learning and life outside the lab.

<details>
<summary>Editing the site</summary>

- **Profile and publications** — Edit [profile.json](source/profile.json). Add paper figures to [assets/files](assets/files/) and reference them as `files/figure.png`. Leave unpublished resource links as `null`.
- **Blog** — Add a Markdown file to [source/_posts](source/_posts/) with `title`, `date` (YYYY-MM-DD) and `categories` (Learning or Life) in its front matter. The date and filename determine the URL.
- **Illustrations** — Put original images in [source/images](source/images/) and use `![Caption](../images/example.png)`. Commit changes to the generated [image and post map](source/metadata/article-map.json) to keep existing links stable.
- **Design** — Edit the [page template](templates/framework.html), [styles](assets/site.css) or [interactions](assets/site.js).

</details>

<details>
<summary>Local preview and deployment</summary>

Run these commands from the repository root with Python 3.12.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r scripts/requirements.txt
.venv/bin/python scripts/build.py --posts
.venv/bin/python -m http.server 8000 --bind 127.0.0.1 --directory build/site
```

Open [localhost:8000](http://127.0.0.1:8000/). Rerun the build after editing the source files. Each push to `main` triggers [GitHub Pages deployment](.github/workflows/pages.yml). Only `build/site/` is published.

</details>
