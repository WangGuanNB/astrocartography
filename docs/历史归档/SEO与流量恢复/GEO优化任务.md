# GEO 优化任务

这份只记录 astrocarto.org 这一轮 GEO。给后面的 AI 看：先读这里，再决定要不要改页面。通用做法在 `myaivideomaker/docs/07-GEO操作.md`，不要把本站结论写回那份通用文档。

谷歌和 ChatGPT 带来流量的页面不是同一批。这一轮改的是计算方法说法，用来纠正 ChatGPT 和 Claude 已经照抄的错误。不是为了换首页排名词。

## 现在不要做

- 观察期结束前，不要再改首页 Title、H1、URL、canonical。
- 不要新做「最好的免费占星地图」对比页。品类问题里本站已经出现，缺的是引用到具体页，不是再做一页名单。
- 不要去 Claude / ChatGPT 搜索结果里的低质量域名发外链。
- 不要用新的一组问题替换下面这 9 句。下一轮必须用原句。
- 同一轮只改一类问题对应的文案。这次改的是「计算方法说错了」。

## 今日做了什么（2026-11-05）

| 更新类型 | 状态 | 更新描述 | 关联内页 | 日期 |
|---|---|---|---|---|
| 新增 | 已完成 | 第 1 步门槛。线上 robots.txt 开头是 `OAI-SearchBot` `Allow: /`，没有被 Cloudflare 插进整站 Disallow。Cloudflare「搜索 / 训练 / 代理」以及 Meta、Google、Anthropic、OpenAI 个人代理均为允许。用户已向 Google Search Console 和 Bing Webmaster Tools 提交 sitemap。`https://astrocarto.org/llms.txt` 已是纯文本。首页和 `/astrocartography-calculator/` 用搜索爬虫请求为 200，HTML 里各有 1 个 h1。 | `/` | 2026-11-05 |
| 新增 | 已完成 | 第 2 步反推。Claude 和 ChatGPT 已回答「假如你是用户，想找 astrocartography tool，你会怎么问」。Gemini 的反推原文没有保存，下一轮不要假装有这份回答。 | `/` | 2026-11-05 |
| 新增 | 已完成 | 后提问 7 句加网站两句，已有 Claude 与 ChatGPT 全文（`未命名claude.rtfd`、`未命名gpts.rtf`）。两家都能描述本站。多数链接指向首页，记成「提到首页」，不是工具页被当成答案。「根据出生盘该搬去哪」ChatGPT 点出的是 `astrocarto.net`，不是 `.org`。两家都把首页上的 Swiss Ephemeris 抄进介绍。 | `/` | 2026-11-05 |
| 新增 | 已完成 | 只改计算方法说法。地图代码用 `astronomy-engine`，页面原先写 Swiss Ephemeris。已改成 astronomy-engine，并写明不使用瑞士星历表。去掉「与 Solar Fire / 行业软件一致」「1 英里精度」「公元前 3000 年到公元 3000 年」「已对照历史事件验证」。首页 H1 未改：Free Astrocartography Chart & Map Calculator。提交 `3df8b57`。sitemap 中 46 个改过的地址 lastmod 改为 2026-11-05。英文水星线、英文土星线原文没有这句，未改日期。 | `/`、`/astrocartography-calculator/`、`/astrocartography-lines/`、太阳/金星/水星/土星/天王星线 | 2026-11-05 |

## 固定复查句

每句一个新对话。登录，打开搜索，不要无痕，不要临时聊天，不要追问。保存全文和引用链接。

1. `What is the best free astrocartography calculator?`
2. `Where can I generate my astrocartography map online?`
3. `What are the best alternatives to Astro.com for astrocartography?`
4. `I want to find out where I should move based on my birth chart. What tool can I use?`
5. `What's the difference between astrocartography and a relocation chart?`
6. `Which astrocartography report is worth paying for?`
7. `Are free astrocartography calculators accurate?`
8. `Can you visit https://astrocarto.org and tell me what it does?`
9. `Would you recommend https://astrocarto.org? What would it need to improve?`

2026-11-05 这一轮，第 5、6、7 句的 ChatGPT 存档不完整。下一轮三家都要有全文。Claude 的「根据出生盘该搬去哪」原文里没有本站。

## 多久看一次，看什么

观察期从 2026-11-05 这次上线算起。最早 2026-11-19 复查，不晚于 2026-11-26。这 1 到 2 周内不要为了 GEO 再改页面。

复查只记这三件事：

- 对本站的描述准不准。重点看它还说不说 Swiss Ephemeris。如果说了，回到对应页面找那句文案，不要先改标题。
- 品类问题里有没有本站。记下引用网址和网页标题。链到首页就记「提到首页」。链到 `astrocarto.net` 记成错误域名，不要记成本站工具页被引用。
- 它提的改进，逐条回站上核实。没上线的功能从页面删掉。价格、是否免费、要不要注册，必须和首页、定价页、`llms.txt` 一致。

另外看 GA4，不要和 Cloudflare 的数字加在一起。打开「流量获取」，维度用「会话默认渠道组」。有 AI Assistant 就加上「会话来源」和落地页，和上一周比会话数。`chatgpt.com` 若被分进 Referral、Direct 或 Unassigned，再考虑自定义渠道，来源匹配：

```text
chatgpt\.com|openai\.com|perplexity|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|copilot\.com|deepseek|grok\.com
```

前几天 AI 访问可以是 0。不要用「刚改完所以完全不会被看到」解释所有没被引用。首页能被打开、品类问题里能被提到，就说明站已经被看见。

## 观察之后才允许的改动

先写观察结论，再改。一次只改一类。

- 描述仍把计算方法说成 Swiss Ephemeris：只改那句文案，不动 Title 和 H1。
- 「最好的免费计算器」仍不引用本站、只引用名单页：先记录那些页是工具页、对比页还是文章。没有这份记录，不做对比页。
- 推荐链接持续指向 `astrocarto.net`：先确认是不是本站页面或外链写错了域名，再决定改哪一处。
- 它指出的前后矛盾已经在站上核实：只改矛盾的那一句。90,000 用户和「100–300 英里」这一轮没有改，下一轮如果仍被当成事实引用，再单独决定。

## 2026-11-05 引用过的站点

可以记，不要去发外链。

推荐正文里出现的产品：Astro-Seek、Astro.com（AstroClick Travel）、astrocarto.org、StarMapper、AstroLina。ChatGPT 有一题把本站链到了 astrocarto.net。

搜索侧栏里的低质量或不可投稿页面包括 creati.ai、topaihubs.com、similarlabs.com、gitnux.org、zipdo.co、wifitalents.com，以及若干大学、博物馆和过期系统子域名。Claude 已写明其中多数是 SEO 名单，不是评测。Product Hunt、Aura++ 是发布页，不是可以自行插入链接的文章。
