<p align="center">
  <img src="./assets/readme/hero.png" width="100%" alt="MotionCool · Motion Skill with Good Taste — 同一个中性导览员的手绘、OS 拼贴与像素 RPG 造型">
</p>

<p align="center">
  <a href="#三套开源画风">中文</a> · <a href="#english">English</a> · <a href="https://motioncool.dev"><strong>官网 motioncool.dev</strong></a> · <a href="https://motioncool.dev/zh/pro">MotionCool&nbsp;Pro</a> · <a href="https://x.com/Jackywxsz">X&nbsp;@Jackywxsz</a>
</p>

**MotionCool** 是把口播稿做成讲解动画的 Agent Skill。免费版内置 3 套画风，在本地导出无水印 MP4。

```bash
npx skills add Jackywxsz/motioncool
```

支持 **Claude Code / Codex / Cursor / Antigravity**。兼容 DeepSeek 等低门槛模型，搭配 Claude、Gemini 或 ChatGPT 效果更佳。

## 三套开源画风

以下为自带模板实跑静帧，均用中性角色（`neutral`）和 1920×1080 横屏。

[放大看原图](./assets/readme/free3-showcase.png) · [播放官网样片](https://motioncool.dev/zh#gallery)

<img src="./assets/readme/free3-showcase.png" width="100%" alt="三张完整静帧依次展示纸蓝手绘笔记的圈画批注、现代 OS 波普拼贴的窗口与键盘，以及像素 RPG 的任务栏与宝箱">

- [纸蓝手绘笔记](library/styles/paper-blue-sketch/design.md) 用圈画和批注讲清概念。
- [现代 OS 波普拼贴](library/styles/os-pop-collage/design.md) 用弹窗和键盘演示操作。
- [16-bit 像素 RPG](library/styles/pixel-rpg-quest/design.md) 把教程步骤变成闯关任务。

### 从口播稿到成片

安装后，试着把这段话发给 Agent，再附上你的口播稿。

> 用 MotionCool 把这段口播做成纸蓝手绘笔记动画。选 16:9 横屏，保留中性导览员。先给我看关键静帧和 480px 宽的手机预览，等我确认字号后再导出无水印 MP4。

<img src="./assets/readme/workflow.svg" width="100%" alt="按口播稿拆镜头，选画风和画幅，检查关键静帧与 480px 宽小屏字号，最后在本地导出无水印 MP4">

### 在本地验证模板

准备 **Node.js 22+、ffmpeg / ffprobe、Chrome 或 Chromium**。渲染器无需另装 npm 依赖。若找不到浏览器，用 `CHROME_PATH` 指定可执行文件。

在仓库根目录或安装后含 [SKILL.md](SKILL.md) 的目录运行。依次导出中性角色、纯图形两组静帧，再打乱播放顺序，检查同一时刻的画面是否一致。

```bash
tool=library/tools/render-papercut.mjs
style=paper-blue-sketch
dir=library/styles/$style

node "$tool" "$dir/template.html" \
  --ratio h --character neutral \
  --stills 1.8,5.4 \
  --outdir review/neutral

node "$tool" "$dir/template.html" \
  --ratio h --character none \
  --stills 1.8,5.4 \
  --outdir review/none

node "$tool" "$dir/template.html" \
  --ratio h --character neutral \
  --check-determinism
```

打开 `review/` 下两组图片，查看原帧和 `*_480宽检查.png`。终端应显示三个时刻全部通过。换画风时，把 `style` 改为 `os-pop-collage` 或 `pixel-rpg-quest` 后重跑整段。

### Free-3 与 MotionCool Pro

<a href="https://motioncool.dev"><img src="./assets/readme/styles-spectrum.svg" width="100%" alt="免费版 3 套横屏画风，Pro 含全部 10 套与三种画幅。点击到 motioncool.dev 观看互动样片"></a>

| 对比项 | Free-3 | [MotionCool Pro](https://motioncool.dev/zh/pro) |
| --- | --- | --- |
| 画风 | 开源 3 套 | 全部 10 套，持续新增 |
| 画幅 | 16:9 | 16:9、4:3、3:4 |
| 角色 | 中性或无角色 | 另含自有 IP 替换引导 |
| 质检 | 静帧、480px 图、确定性检查 | 另含多画幅导演级质检 |
| 授权 | [MIT 开源](LICENSE) | 一次买断，持续更新 |

两版均兼容 DeepSeek，均在本地渲染无水印 MP4。Pro 另含旗舰新作**温暖毛绒羊毛毡**、软陶粘土微缩、小王子水彩绘本、新中式留白水墨、黑白网点漫画、复古剪纸和超现实拼贴。[观看 10 套互动样片](https://motioncool.dev)

[购买 MotionCool Pro](https://motioncool.dev/zh/pro) 后 100% 线上自动交付。早鸟价 **¥59 / $9.9** 截至 2026-12-31，2027 年起恢复 **¥99 / $19**。

### 芽仔与自有 IP

官网样片中的**芽仔（Yazai）是作者个人自用 IP，仅限演示，不开放商用。开源版和 Pro 交付包均不包含芽仔。**

可以直接使用内置的可商用中性导览员（`neutral`），或选择无角色的纯图形模式（`none`）。Pro 提供自有品牌 IP 替换引导。专属角色定制请访问[官网](https://motioncool.dev/zh)或联系 [support@motioncool.dev](mailto:support@motioncool.dev)。

## English

**MotionCool** turns a voiceover script into an animated explainer. Run the install command at the top of this page in your terminal. The skill works in Claude Code, Codex, Cursor and Antigravity. You can use DeepSeek and other accessible models. For best results, try Claude, Gemini or ChatGPT.

**Try it.** Paste your script into your agent and ask it to make a 16:9 Paper Blue Sketch explainer with the neutral guide. Review key frames at 480px wide before exporting a watermark-free MP4 locally.

**Run the [template checks](#在本地验证模板)** with Node.js 22+, ffmpeg, ffprobe and Chrome or Chromium. From the folder containing [SKILL.md](SKILL.md), run the shell block above. Check both sets of stills in `review/` and look for three passing frame comparisons.

**Free-3** includes [Paper Blue Sketch, Modern OS Pop Collage and 16-bit Pixel RPG](./assets/readme/free3-showcase.png) in 16:9. [MotionCool Pro](https://motioncool.dev/en/pro) adds 4:3 and 3:4, director-level review across formats, a guide to using your own IP, and [all 10 styles](https://motioncool.dev/en#gallery), including Warm Plush Wool Felt. Future styles are included.

**One-time purchase** with automatic online delivery and updates. Pay **¥59 / $9.9** through December 31, 2026, or **¥99 / $19** from 2027.

**Character rights.** Yazai (芽仔) is the author's personal demo character, excluded from both editions and unavailable for commercial use. Use the built-in guide licensed for commercial use (`neutral`) or graphics alone (`none`). For custom characters, contact [support@motioncool.dev](mailto:support@motioncool.dev).

### 许可与声明 · License

开源代码、内置中性角色与合成音效采用 [MIT](LICENSE) 许可。Xiaolai 和 Excalifont 字体遵循 SIL Open Font License 1.1。

Free-3 code, the neutral guide and synthesized effects use the MIT license. See [third-party notices](THIRD-PARTY-NOTICES.md) and [font licenses](licenses/) for the bundled fonts.
