---
name: motioncool
description: 开源全画布讲解动画 Skill：内置 paper-blue-sketch（纸蓝手绘笔记）、os-pop-collage（现代 OS 波普拼贴）与 pixel-rpg-quest（16-bit 像素 RPG）3 套一等全画布风格，支持 16:9 横版成片与 none（纯图形）/ neutral（原创可商用中性小导览员）角色模式。开箱跑通静帧确认、确定性校验与渲染质检。
metadata:
  version: "0.5.0"
  tier: "free"
  styles: ["paper-blue-sketch","os-pop-collage","pixel-rpg-quest"]
  formats: ["h"]
  characterModes: ["none","neutral"]
---

# MotionCool（开源免费版）

全画布讲解动画 Skill（版本 `0.5.0`）：内置 **3 套一等全画布风格**，支持 `h`（16:9 横版，1920×1080），默认采用无版权风险的 `neutral` 中性导览角色，并可随时切换纯图形模式。

## 首次使用：1 分钟环境自检（可选）

`SK` 为本 `SKILL.md` 所在目录绝对路径（路径均加引号），零额外 npm 依赖，开箱即跑：

```sh
node "$SK/library/tools/env-check.mjs"
```

检查 Node.js 22+、`ffmpeg`/`ffprobe` 与本地 Chrome / Chromium；缺失项会直接给出安装命令，全部通过后即可开工。

## 可用风格清单（共 3 套）

| 风格 | 气质与适用题材 | 核心资产 |
|---|---|---|
| `paper-blue-sketch`（纸蓝手绘笔记） | 暖纸白、逐笔描线、纸蓝/亮橙；适合概念拆解与复盘 | [说明](library/styles/paper-blue-sketch/design.md)、`template.html`、`engine.js` |
| `os-pop-collage`（现代 OS 波普拼贴） | 点阵桌面、Mac 交通灯窗、3D 键盘；适合产品与 AI 工具拆解 | [说明](library/styles/os-pop-collage/design.md)、`template.html`、`engine.js` |
| `pixel-rpg-quest`（16-bit 像素 RPG） | 暮蓝 Bayer、QUEST HUD、JRPG 对话字幕；适合步骤闯关教程 | [说明](library/styles/pixel-rpg-quest/design.md)、`template.html`、`engine.js` |

## 轻量两拍确认工作流（从需求到成片只停两次）

### 第 1 拍：一屏收齐缺失选择（只问一次）

收到文案或需求后，**把用户没说清的选项合并在一条简短消息里一次问清**（用户开场已说明的项直接带入，不重复追问；无人值守/自动模式按合理默认推进并记录）：

1. **风格**：上方 3 选 1；
2. **画幅**：`h`（16:9 横版，1920×1080）；
3. **角色模式**：`neutral` 默认导览员 / `none` 纯图形；
4. **声音与字幕**：自有口播音频 / 无声演示 / AI 配音；字幕烧进画面还是导出一版无字幕（`--nosub`）给剪映用。若需调用付费 TTS API，**在此直接一并报出预估费用**，后续不再单独停顿问费用。

### 第 2 拍：3 张代表静帧快看 → 点头后直出成片

1. **建页与 3 张代表静帧（几秒出图）**：第 1 拍确认后，从 `library/styles/<风格>/` 复制模板（`template.html` + `engine.js`，或模块风格 `index.html` + `art.mjs` + `timeline.mjs`），按 [导演手册](references/directing.md) 写好分镜 `window.TL` 与确定性 `window.seek(t)`（就绪置 `window.ready = true`；混排实拍/录屏见 [混合实拍指南](library/styles/_shared/HYBRID-MEDIA.md)），立即导出**开头 / 中段 / 结尾 3 张代表静帧**（自动附带 `*_480宽检查.png` 手机可读性检查图）：
   ```sh
   node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio h --character neutral --stills 1.8,5.4,8.2 --outdir "<项目>/review/stills"
   ```
   把 **3 张静帧 + 简明镜头表** 发给用户快速确认画面与角色效果。
2. **点头后直出全片 + 后台静默质检（不再额外停顿）**：
   - 用户确认 3 张静帧后，直接一气呵成完成配音/时间对齐（如需）与全片渲染，**无需中途停下来等 60 秒动态样片或二次确认费用**（仅当用户主动要求时才用 `--from 0 --to 60` 等可选参数）：
     ```sh
     node "$SK/library/tools/render-papercut.mjs" "<项目>/index.html" --ratio h --character neutral --audio "<口播音频.wav>" --music none --sfx auto --format jpeg -o "<项目>/out/video.mp4"
     ```
     铺底音乐可传自有免版权音频 `--music "<bgm.mp3>"`；无声演示传 `--no-audio`。
   - **后台静默质检与自动修复**：依次在后台运行跨序确定性校验（`--check-determinism`）、双层反幻灯片门禁（`motion-audit.mjs --strict`）、黑帧/卡死卫生检（`richness.mjs`）与手机字号/2-pass `-14 LUFS-I` 响度复核；若任意门禁未过，Agent 后台自动修复并重跑，不向用户堆砌工程日志或追加审批。
3. **干净交付**：直接给出最终 MP4 路径，并提示如需回剪映/CapCut 统一做字幕，可一键追加 `--nosub` 导出干净无字幕版本。

## 参考手册与角色模式

- 支持角色模式：`none`（无角色纯图形讲解）、`neutral`（原创可商用几何胶囊小导览员，按风格自动换肤，默认）（可通过 `--character`、`?character=` 或 `CONFIG.characterMode` 随时切换）。
- 按[口播验收](library/docs/narration-review.md)逐句回拼、核对演示与截图、节奏和混音。
- 导演与分镜原则见 [导演手册](references/directing.md)，音频与响度见 [声音与混音](references/voice.md)。
- 2.0 真动效实战、主题动态元素扩展与自定义 IP 工程接入见 [2.0 实战手册](library/docs/motioncool-2.0.md)、[主题元素扩展](library/docs/topic-elements.md) 与 [自定义 IP 接入](library/docs/ip-onboard.md)。

## 画面与动画判断原则

- **动作不放慢**：口播变长只延停留，拉慢动作会让片子发黏。
- **静止可以，漂浮不行**：每个元素都要有“起始 → 变化 → 落定”。
- **字数上限是硬限制**：按画面槽位换短词或换布局，不缩小字号硬塞。
- **信息字大而疏朗**：大字主结论与图解分清主次，不把整句口播堆进画面。
- **角色克制出场**：建议在 30%–50% 有叙事价值的关键镜出场，零连续相邻出场；不需要角色时直接切 `--character none`。
- **严格刚体与零描边字**：角色一律等比刚体缩放（`|scaleX| === |scaleY|`），画布禁止使用 `ctx.strokeText`。

## 升级 MotionCool Pro

免费版开放 **3 套全画布风格** 与 **16:9 横版**。MotionCool Pro 包含：
- 全套 **11 套全画布风格**；
- 完整 **四画幅输出**（`h` 16:9 横版 / `h43` 4:3 图文横版 / `v34` 3:4 竖版 / `v916` 9:16 竖屏短视频）；
- **`custom` 自有角色插槽** 与 2 分钟拖图 / 一句话换 IP 指南。
- 官网：<https://motioncool.dev>
- Pro 升级页面：<https://motioncool.dev/zh/pro>
