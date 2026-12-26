# 口播工具速查

在技能根目录用 Node 22+ 执行，另需 FFmpeg、ffprobe、Chrome。把下方 P 换成项目目录。示例输入均为用户授权的本地文件。

## 主物

```sh
P="./demo"
T="library/tools"
node "$T/subject.mjs" search "$P" --id lens --local ./lens.png --author "作者名" --license "授权说明"
node "$T/subject.mjs" cutout "$P" --id lens
node "$T/subject.mjs" frame "$P" --id lens --style paper-blue-sketch
node "$T/subject.mjs" credits "$P"
```

没有本地图才把 search 的本地参数换成 `--query "camera lens"`，只发明确可公开的通用词，禁止人名、客户信息、稿件或文件名。最多检查十二条 Commons 候选，采用首条可追溯的 CC0、公有领域或带版本 CC BY。核对 `subjects/lens/candidates.json` 和原始许可页，待复核项不会进入署名。相同 ID 与查询复用校验过的源图，`--offline` 禁止联网，未命中时请改用本地文件。每件主物用独立 ID，项目根目录的 CREDITS.md 会保留手写段落。

先加载 `styles/_shared/hybrid-media.js` 和 `subject-frame.js`。读取 `subjects/lens/manifest.json` 的 frame，用其 src 相对项目根目录加载图片，解码后在 seek 中调用 `drawSubjectFrame(ctx, rect, image, frame)`。frame 命令登记参数，实际绘制随画布尺寸变化。PNG 有透明通道时保留原图，其余图片优先用 macOS 14+ 本机 Vision 去底。缺工具或无前景时原图入框。黑白底各检查一次边缘，透明毛边和多人误选需人工处理。

## 人窗、裁边和声音

- 短出镜素材已有 plan.json 时跑 `node "$T/talk/shots.mjs" ./speaker.mp4 "$P" --face-track auto`。默认 off。每镜五点采样，取主脸并集留出头顶。查看 review/shots/shots.png。把对应的 `plan.presenter.shots[i].faceBox` 传到 PresenterCamera 的轨道项或 drawOpts，自动适配 hero、side、pip。无检测用居中裁，手写 crop 优先。多人和大幅移位须复核。
- 完整口播跑 `node "$T/talk/ingest.mjs" ./talk.mp4 ./script.txt "$P" --asr-json ./words-from-whisper.json --trim auto`。逐词 JSON 需 segments[].words[] 含 word/start/end。省略 ASR 文件时需要本地已缓存的识别模型。仅唯一、整词、顺序匹配的定稿才裁，邻句至少隔 240 ms，首尾各保留最多 160 ms。原片保留，使用 input/source.json 指向的新片和 asr/ 下的新词轴。回听数字、轻声和句尾。
- 给 render-papercut.mjs 或 render-shots.mjs 加 `--foley style`，在 TL.sfx 写 `{at:1.2, kind:'pop', x:0.25}`，x 从左至右为 0 到 1，未写保持原声像。纸、毡、水彩低通 6200 Hz，OS 和像素缩短淡入。单声道复听人声。

## 渲染前后

```sh
node "$T/shot-plan.mjs" "$P/index.html"
node "$T/rhythm-audit.mjs" "$P" --strict
node "$T/audio-boundary.mjs" "$P" --strict
node "$T/render-papercut.mjs" "$P/index.html" --audio "$P/voice.wav" --music none --foley style --motion-log "$P/review/motion-log.json" -o "$P/out/video.mp4"
node "$T/look.mjs" "$P" --strict
```

- 计划每镜填写 layout 或 archetype、transition、events。时间统一为全片绝对值，from/to 与 events[].frame 为帧，左闭右开。也可直接审计 TL JSON，start/end、events[].at、lastProtectedBeat 是秒，motionWindows[].to 为结束帧。无事件请写空数组。超过 4 秒的静尾、相邻同构图、连续三次同转场和至少三镜且占比 ≥60% 的主导构图会标红。
- TL.marks 可写 `{"预算":1.2}`，否则用镜内事件做手机前后对照。TL.sfx 显式空数组表示无需拟音。边界按本地 WAV 时长或事件 duration 加可选 tail 秒数估计，不能验证实际听感。自定义音效列表用 `look.mjs --sfx 文件` 指定数组。
- look 默认读 review/shot-plan.json、review/motion-log.json、out/video.mp4、input/transcript.txt 和 asr/captions.json，可用 --plan、--log、--video、--script、--captions 分别覆盖。像素层需要 Python、NumPy 和 OpenCV。页面需暴露运动日志导出接口。review/look.json 中 * 表示全片，逐镜数据见 details。缺证据为 unknown，只有显式空音效可 skip。--strict 在必测项缺失或失败时返回非零。再看 marks_check.png 和 richness_scan.png，逐帧确认遮挡和字幕。

### 四套模板的实物镜头

将以下脚本放在模板启动脚本之前，保留模板自带的共享脚本。时间用全局帧，含起点、不含终点。示例使用横版，先按上文生成 lens 的 cutout.png，有透明通道的图请改用 manifest.frame.src 实际指向的文件。

```js
window.TL = {
  fps: 30, duration: 5, title: '掌上摄影机',
  motionV3: {steady: true, camera: 'whip-snap-hold', focus: true, eventHUD: true, initialXP: 0.2},
  shots: [{
    id: 'A', from: 0, to: 150, layout: 'object', title: '一秒有多少格？',
    subject: {src: 'subjects/lens/cutout.png', rect: {x: 540, y: 200, w: 840, h: 600}},
    events: [{frame: 63, xp: 0.3, hud: {coins: 180}}]
  }]
};
```

不声明 motionV3 时沿用模板原行为。纸蓝主物镜头固定图内倍率，可选 0.48 秒甩镜落稳，subject.actor 可指定已加载角色的 pose、x、y、h。OS 的 focus 隐去菜单栏、键盘和散落图标。超现实的 steady 关闭背景漂移和缓推，转场用下一镜的 transition。像素的 eventHUD 按 xp 增量及 hud 绝对值更新，初始值用 initialXP、initialHUD，主物对齐 4 像素网格。四套模板自动生成 __motionPlan。要逐镜改字，请在启动前读入 shots/A.json 等独立文件，声明跨镜 dependsOn，共享 HTML 变化会使所有镜头失效。

### Studio Kinetic 3D

原生场景 JSON 仍按对应画风说明用 render-studio-3d.mjs 出片。对已把 createStudio 接到 window.seek(t) 并声明 __motionPlan 的本地 HTML，shot-plan.mjs、director-board.mjs 与 render-shots.mjs 可统一加 `--gpu` 使用 macOS 的 ANGLE Metal。首次绘制等待图像解码，studio.render 返回 cached 时沿用上帧。保持三步参数一致，GPU 与默认模式的缓存独立。纯 JSON 不能直接当成 HTML 输入。
