---
name: motioncool
description: 开源全画布讲解动画 Skill，内置纸蓝手绘笔记、现代 OS 波普拼贴、16-bit 像素 RPG、新中式留白水墨、黑白网点漫画分镜与深林纸雕剧场 6 套风格。支持 16:9 横版、none（纯图形）与 neutral（中性导览员），可做静帧确认、确定性校验与渲染质检。
metadata:
  version: "0.5.0"
  tier: "free"
  styles: ["paper-blue-sketch","os-pop-collage","pixel-rpg-quest","neo-ink-editorial","manga-halftone","retro-papercut"]
  formats: ["h"]
  characterModes: ["none","neutral"]
---

# MotionCool（开源免费版）

全画布讲解动画 Skill（版本 `0.5.0`）：内置 **6 套一等全画布风格**，支持 `h`（16:9 横版，1920×1080），默认采用无版权风险的 `neutral` 中性导览角色，并可随时切换纯图形模式。

## 首次使用：1 分钟环境自检（可选）

`SK` 为本 `SKILL.md` 所在目录绝对路径（路径均加引号）。常规模板零额外 npm 依赖，开箱即跑：

```sh
node "$SK/library/tools/env-check.mjs"
```

检查 Node.js 22+、`ffmpeg`/`ffprobe` 与本地 Chrome / Chromium；缺失项会直接给出安装命令，全部通过后即可开工。

## 可用风格清单（共 6 套）

| 风格 | 气质与适用题材 | 核心资产 |
|---|---|---|
| `paper-blue-sketch`（纸蓝手绘笔记） | 暖纸白、逐笔描线、纸蓝/亮橙；适合概念拆解与复盘 | [说明](library/styles/paper-blue-sketch/design.md)、`template.html`、`engine.js` |
| `os-pop-collage`（现代 OS 波普拼贴） | 点阵桌面、Mac 交通灯窗、3D 键盘；适合产品与 AI 工具拆解 | [说明](library/styles/os-pop-collage/design.md)、`template.html`、`engine.js` |
| `pixel-rpg-quest`（16-bit 像素 RPG） | 暮蓝 Bayer、QUEST HUD、JRPG 对话字幕；适合步骤闯关教程 | [说明](library/styles/pixel-rpg-quest/design.md)、`template.html`、`engine.js` |
| `neo-ink-editorial`（新中式留白水墨） | 宣纸留白、枯笔禅圆、朱砂方印；适合思维心法与方法论 | [说明](library/styles/neo-ink-editorial/design.md)、`template.html`、`engine.js` |
| `manga-halftone`（黑白网点漫画分镜） | 斜切多格、45° 网点、速度线；适合反常识与快节奏拆解 | [说明](library/styles/manga-halftone/design.md)、`template.html`、`engine.js` |
| `retro-papercut`（深林纸雕剧场） | 棉白暖纸、深松绿纸雕拱门、12fps 折纸/卡槽/火漆；适合知识口播与痛点剖析 | [说明](library/styles/retro-papercut/design.md)、`template.html`、`engine.js` |

## 轻量两拍确认工作流（从需求到成片只停两次）

### 第 1 拍：一屏收齐缺失选择（只问一次）

附本地主物缩略图和署名，**把用户没说清的选项合并在一条简短消息里一次问清**（用户开场已说明的项直接带入，不重复追问；无人值守/自动模式按合理默认推进并记录）：

1. **风格**：上方 6 选 1；
2. **画幅**：`h`（16:9 横版，1920×1080）；
3. **角色模式**：`neutral` 默认导览员 / `none` 纯图形；
4. **声音与字幕**：自有口播音频 / 无声演示 / AI 配音；字幕烧进画面还是导出一版无字幕（`--nosub`）给剪映用。若需调用付费 TTS API，**在此直接一并报出预估费用**，后续不再单独停顿问费用。

### 第 2 拍：离线看板，点头后直出

保留模板的相对目录、字体和共享脚本，写好 `window.TL`、确定性 `window.seek(t)`（秒），加载完置 `window.ready = true`。主物署名写进项目 `CREDITS.md`。实拍见[安全区](library/styles/_shared/HYBRID-MEDIA.md)。

可选 `window.__motionPlan = () => ({schema:1, fps:30, shots:[{id:"S01",from:0,to:150,dependsOn:[]}]})`。按全局帧连续覆盖整片，含起点不含终点。页面自行加载 `shots/S01.json` 等局部文案，跨镜可见内容在使用方的 `dependsOn` 填来源镜号。声明不全时保留共享文件。无声明按 TL.shots、显式 BEATS 或整片 single 处理。

```sh
T="$SK/library/tools"
P="<项目>"
node "$T/director-board.mjs" "$P/index.html" --draft
# 打开 review/board.html 看首中尾及 480px，按镜号导出批注，确认后对齐原声
node "$T/render-shots.mjs" "$P/index.html" --incremental --audio "$P/voice.wav" -o "$P/out/video.mp4"
node "$T/director-board.mjs" "$P/index.html" --final
```

无声省略 `--audio` 与文件名。各步保持相同画幅（`--ratio h`）、角色和字幕参数。`director-board.mjs` 生成 MotionCool 原创日光美术馆策展审片台（含全景胶片时间轴、480px 手机安全区框与单镜一键复制 `--changed` 命令）。改字先用 `render-shots.mjs "$P/index.html" --plan --changed S03` 核对影响，再重复增量渲染和终板。按[声音说明](references/voice.md)与[口播验收](library/docs/narration-review.md)复核声画，后台查确定性、motion-audit、richness、手机可读性和 -14 LUFS-I，失败定位到镜。交付 MP4、署名和审片板，保留相对目录，`--nosub` 可出无字幕版，不自动发布。

## 参考手册与角色模式

- 支持角色模式：`none`（无角色纯图形讲解）、`neutral`（原创可商用几何胶囊小导览员，按风格自动换肤，默认）（可通过 `--character`、`?character=` 或 `CONFIG.characterMode` 随时切换）。
- 按[口播验收](library/docs/narration-review.md)逐句回拼、核对演示与截图、节奏和混音。
- 导演与分镜原则见 [导演手册](references/directing.md)，音频与响度见 [声音与混音](references/voice.md)。
- 2.0 真动效实战、主题动态元素扩展与自定义 IP 工程接入见 [2.0 实战手册](library/docs/motioncool-2.0.md)、[主题元素扩展](library/docs/topic-elements.md) 与 [自定义 IP 接入](library/docs/ip-onboard.md)。

## 画面与动画判断原则

- **打造风格世界（严禁硬套固定模板）**：每个风格是一套三层风格世界（物理材质与光影宪法 × 语义原语家族 × 按句现场造物 / `customBuilder`），每条片须围绕真实口播语义设计隐喻道具与构图，严禁把旧样片的固定道具或版式拿来生搬硬套。
- **动作不放慢**：口播变长只延停留，拉慢动作会让片子发黏。
- **静止可以，漂浮不行**：每个元素都要有“起始 → 变化 → 落定”。
- **字数上限是硬限制**：按画面槽位换短词或换布局，不缩小字号硬塞。
- **信息字大而疏朗**：大字主结论与图解分清主次，不把整句口播堆进画面。
- **角色克制出场**：建议在 30%–50% 有叙事价值的关键镜出场，零连续相邻出场；不需要角色时直接切 `--character none`。
- **严格刚体与零描边字**：角色一律等比刚体缩放（`|scaleX| === |scaleY|`），画布禁止使用 `ctx.strokeText`。

## 升级 MotionCool Pro

免费版开放 **6 套全画布风格** 与 **16:9 横版**，MIT 开源许可，可商用。MotionCool Pro 包含：
- 全套 **13 套全画布风格**（6 款开源免费 + 7 款 Pro 进阶）；
- 完整 **四画幅输出**（`h` 16:9 横版 / `h43` 4:3 图文横版 / `v34` 3:4 竖版 / `v916` 9:16 竖屏短视频）；
- **`custom` 自有角色插槽** 与 2 分钟拖图 / 一句话换 IP 指南。
- 官网：<https://motioncool.dev>
- Pro 升级页面：<https://motioncool.dev/zh/pro>
