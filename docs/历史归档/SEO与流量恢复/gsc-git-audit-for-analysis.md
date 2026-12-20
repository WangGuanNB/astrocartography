# GSC 下跌 × Git 变更 — 给 Claude 的分析包

> 生成日期：2026-10-23  
> 仓库：`astrocartography` / https://astrocarto.org  
> 机器可读版：**`gsc-git-audit-for-analysis.json`**（建议 Claude 优先读 JSON）

---

## 1. 业务背景（来自站内文档，非 GSC API）

| 指标 | 数值 / 说明 |
|------|-------------|
| GSC 属性 | `sc-domain:astrocarto.org` |
| 文档数据区间 | 2026-06-24 ~ 2026-09-21 |
| 近 7 天 vs 前 7 天 | 全站展示 **-12.9%**，点击 **-30.4%**；英文首页展示 **-34.3%**，点击 **-40.5%** |
| 首页占全站点击损失 | ~**65%**；展示损失 ~**76%** |
| 全站平均排名 | ~8.49，**未整体崩塌** |
| 英文首页排名 | 约 **7.57 → 8.58**（-1 位量级） |
| 主因（文档结论） | **展示减少** + 排名略降 + CTR 小幅降，**非**单一技术故障 |
| Plus 上线 | 2026-09-18；文档认为下跌 **9/15 已开始**，**未证明** Plus 导致 SEO 跌 |
| 已做修复（9/21） | 首页 ISR **7 天 → 1 天**；首页多语言 **sitemap lastmod** 修正 |

---

## 2. 2026-04-08 ~ 04-30 全部提交（19 条）

```
2026-04-29 ed04b1b chore: add wrangler to devDependencies for CI deployment
2026-04-29 42a2e39 feat: migrate database from Supabase PostgreSQL to Cloudflare D1 SQLite
2026-04-29 999f1ba 开启paypal支付
2026-04-28 7ae5139 提交
2026-04-28 3762d8b 提交外链徽章
2026-04-28 cfa2919 提交外链徽章
2026-04-26 728fa72 首页的搜索意图修改
2026-04-24 2a92865 提交徽章
2026-04-23 0c2647b 提交Google文章
2026-04-20 f24575e 提交修复
2026-04-20 3ee8410 提交验证
2026-04-20 8f9ce22 提交webmaster的验证
2026-04-16 54ca9ee 解决部署
2026-04-15 9d85105 提交composite-chart-calculator
2026-04-13 6edccca 提交暂时不配置paypal
2026-04-13 027786b 提交paypal支付
2026-04-11 cacc6f1 修复pc端无法用Ask AI
2026-04-09 8a8525e 提交solar return chart内页
2026-04-08 5b61348 新增支持历史记录和下载星图
```

### 2.1 高信号提交（4 月 SEO）

| 日期 | Hash | 摘要 | 首页 Title/H1 | 正文/结构化数据 | Sitemap | Robots |
|------|------|------|---------------|-----------------|---------|--------|
| 04-23 | `0c2647b` | Google 文章 / metadata | **改** OG、Twitter、robots、title template | 否 | **改** lastmod 04-23 | 无 |
| 04-26 | `728fa72` | 首页搜索意图 | **未改** hero H1 | **大改** introduce + FAQ + **FAQPage JSON-LD** | lastmod 04-26 | 无 |
| 04-20 | `8f9ce22`~`f24575e` | Yandex 验证 | layout meta 加又删 | 否 | 无 | 无 |
| 04-29 | `42a2e39` | D1 迁移 | — | — | — | —（基础设施风险） |

**4 月未动：** `public/robots.txt`、`middleware`、`messages/en.json` 的 `metadata.title`（首页 SERP title 来源需 Claude 结合 `page.tsx` generateMetadata 再确认）。

---

## 3. 2026-09-01 ~ 09-30 与首页相关的提交（节选）

| 日期 | Hash | 与首页关系 |
|------|------|------------|
| 09-21 | `6729224` | **首页** `revalidate` 7d→1d；sitemap lastmod |
| 09-20 | `cbc9dae` | 全语言 landing **pricing 文案**（非 hero H1） |
| 09-19 | `1163de0` | 首页 UI：隐藏 Free 标签、徽章横排 |
| 09-19 | `33cd8ea` | **内链**：多语言首页 branded anchor |
| 09-19~20 | 多个 footer | 合作伙伴 dofollow 徽章（出站链接图谱） |
| 09-18 | `33a6bcf` | Plus 定价上线（文档：非下跌主因） |
| 09-23 | `342d681` | Lines hub、删 about/color 等、sitemap（**非首页正文**） |

**9 月 Git 未识别到：** 英文首页 `hero.title` / `messages.metadata.title` 的专门提交。

---

## 4. 给 Claude 的任务说明（可复制）

```
你是 SEO 与技术变更分析师。输入：
1) docs/gsc-git-audit-for-analysis.json
2)（若用户提供）GSC 导出：按周的展示/点击/排名/CTR，页面=英文首页 /

请完成：
- 将下跌时间段与 commit 日期对齐（考虑 GSC 2–5 天延迟）。
- 分类变更：metadata / 正文意图 / 结构化数据 / ISR·sitemap / 基础设施 / 内链·footer。
- 对每条假设给出：支持证据、反证、置信度（低/中/高）。
- 明确区分「4 月窗口」与「9 月窗口」是否同一现象。
- 输出：Top 3 可能原因 + 建议下一步只读验证（GSC 面板路径）。
不要建议同时改 Title、H1、Hero、定价。
```

---

## 5. 本包不包含的数据

- GSC Performance / Indexing / Crawl stats 原始导出  
- Cloudflare 请求日志、5xx 率  
- 竞品 SERP 截图  

把 **gsc-report-2026-09-21.xlsx** 或 GSC 查询级 CSV 和本文件一起发给 Claude 效果最好。
