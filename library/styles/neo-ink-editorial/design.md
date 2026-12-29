# 新中式留白水墨（neo-ink-editorial）：风格宪法与导演手册

本风格包为一等全画布风格（已正式转正 `site: true`），以 **宣纸大片东方留白 × 青灰水墨远山云雾 × 枯笔飞白禅圆 × 朱砂篆刻方印 × 宋明编排书页排版 × 7 姿势苍劲枯笔焦墨芽仔** 为核心语言。色板与三画幅参数在 `skin.json`；元数据与四转场在 `style.json`；运行时引擎、样式、模板与 7 姿势精灵在 `engine.js`、`stage.css`、`template.html`、`ip/yazai/`。

## 1. 东方气韵与编辑级排版铁律（拒绝套皮）

- **45%–55% 大片东方留白纪律**：
  - 全画布以温润米白生宣/熟宣底（`#F6F2E9` / `#F2ECE0`）配合程序化细宣纸纤维纹理、极淡米褐微斑与柔和边角墨气构筑真实纸感；
  - 严禁把画面塞满卡片或大块实心色块，必须保留 **45%–55% 呼吸留白**，让远山云雾、枯笔禅圆、宋体标题与芽仔在气韵中自然对话。
- **水墨浓淡层次与朱砂克制用色**：
  - 墨分五色：浓墨主字 `#1F1E1C`、淡墨次字 `#5B5750`、远山淡墨 `#9A9891`、青灰石色 `#7A8B8A`、暮墨暗底 `#1E2226`；
  - 仅以 **朱砂印泥 `#B83227` / `#C4362B`** 作点睛印章、重点下划线与细饰线，以 **石绿青苔 `#6B8568`** 映衬墨石台座与芽仔嫩芽，绝不引入霓虹高饱和杂色。
- **字体锐度与零 `ctx.strokeText` 红线**：
  - 标题与章回采用优雅衬线宋体回退栈（`"Songti SC", "STSong", "Noto Serif SC", "PingFang SC", serif`），正文与说明采用清晰黑体/宋体搭配；
  - 全引擎与模板严守 **0 `ctx.strokeText`** 铁律（静态 + 运行时单测双重守卫），杜绝任何描边糊字。
- **跨序确定性铁律**：
  - 全引擎严禁使用 `Math.random()`，所有宣纸纤维、枯笔飞白、印章石刻残边、远山云烟与微风松枝均采用固定种子确定性伪随机，保证任意 `seek(t)` 3/3 逐像素一致。

## 2. 水墨东方视觉母题与编辑排版组件（`engine.js`）

| 组件 API | 东方视觉与动效特征 | 适用讲解语境 |
|---|---|---|
| `drawRicePaper(ctx, opts)` | 温润宣纸底材（支持 `light` 生宣米白与 `dark` 暮墨暗底），程序化宣纸细纤维 + 微斑 + 边角淡墨云气 | 全画布底材、对照板亮/暗场景底 |
| `drawInkMountains(ctx, opts)` | 多层次淡墨与青灰石色层叠远山 + 柔和雾气留白带，云烟随 `t` 缓慢水平漂移 | 远景留白、心法开篇、书页页脚意境 |
| `drawPineBranch(ctx, opts)` | 左上/右上探角焦墨写意松枝与松针簇，随微风极轻缓摇曳 | 大道至简心法页、书页右上/左上破角 |
| `drawInkBamboo(ctx, opts)` | 角落克制墨竹枝叶，微风轻曳不抢主体 | 对比卷轴页、读书拆解页边角气韵 |
| `drawInkRockPedestal(ctx, cx, baseY, opts)` | 淡墨皴笔山石 + 石绿青苔斑块与细草台座 | 芽仔稳立其上，自然接地不悬空 |
| `drawInkEnso(ctx, cx, cy, r, opts)` | 枯笔飞白水墨禅圆（粗细自然过渡 + 干笔飞白收尾 + 轻微湿墨晕边），支持沿路径逐笔书写展开 | `观势 → 破局 → 复利` 等核心认知模型节点 |
| `drawInkBrushDivider(ctx, x, y, w, opts)` | 枯笔渐细横/竖水墨分隔笔触 | 主标题下方气韵收束 |
| `drawInkArrow(ctx, x1, y1, x2, y2, opts)` | 细墨连接箭头（可配朱砂起止小圆点） | 禅圆递进关系与逻辑指向 |
| `drawVermilionSeal(ctx, cx, cy, text, opts)` | 朱砂篆刻方印/闲章（支持 `yin` 阴文与 `yang` 阳文），带手工石刻残边微白斑与落印刚体缩放 + 印泥涟漪 | 标题旁定调印章、结论落章、章节闲章 |
| `drawVerticalTag(ctx, x, y, text, opts)` | 宋明竖排题签（细双墨线宣纸签 + 顶部朱砂饰杠 + 竖排宋体字） | 章回标注、目录题签、书页页眉 |
| `drawEditorialCard(ctx, rect, opts)` | 宋明编排宣纸卡片（细墨双线框 + 左侧极细朱砂竖杠 + 柔和纸影 + 高清宋体/黑体排版） | 对比拆解、原理阐释、读书笔记摘录 |
| `drawInkScrollFrame(ctx, rect, opts)` | 古典卷轴/书页装裱框（泥金/墨木轴头 + 细双墨线 + 展开动效） | 竖版三步拆解、左右卷轴对照、终章卷轴 |
| `drawInkNoteSlip(ctx, rect, opts)` / `drawInkInboxTray(ctx, rect, opts)` | 宣纸竖笺（细双墨线 + 竖排宋体 + 小印）与案头收笺木匣（带朱砂计数圆印 `+2` 与落印涟漪） | 灵感随记如墨叶落匣、素材收集收纳 |
| `drawInkFoldingScreen(ctx, rect, opts)` / `drawInkSoundwave(ctx, rect, opts)` | 宋明宣纸折屏（朱笔干笔斜划消去旧焦虑）与水墨竖条声波柱（随节奏律动 + 朱砂波峰点） | 破立对照、口述语音输入与删繁就简 |
| `drawInkRipple(ctx, cx, cy, opts)` / `drawInkMotes(ctx, opts)` | 朱砂/淡墨水波涟漪与轻岚淡墨浮尘 | 落印立项气韵扩散、宣纸留白柔和呼吸微动 |
| `drawInkSealAlbum(ctx, rect, items, opts)` / `drawInkProgressRuler(ctx, rect, opts)` | 六格宋明印谱全链路（`01→06` 细墨格 + 依次落朱砂圆印 + 细朱红丝线贯通）与底部墨迹进度尺 | 6 步工作流全链路拉通与自动化推进 |
| `drawInkCompareBars(ctx, rect, bars, opts)` | 水墨双墨条对比（淡墨旧常态 vs 浓墨朱砂新转化） | 终章对比收官与转化结果证言 |
| `drawInkCaption(ctx, t, tl, opts)` | 底部宣纸底细墨框旁白字幕条（左右极细朱砂饰线，无厚重粗边框），关键词配朱砂细下划线/淡朱砂高亮 | 全片底部口播字幕（480px 手机端锐利可读） |

## 3. 7 姿势枯笔焦墨芽仔刚体纪律与演出模式

### V25 四个水墨空间

先选景别再放图解：`drawInkSpaceBackdrop(ctx, w, h, preset, t, {seed, texture})` 不画字，不依赖上一帧。`mist-clutter` 用冷灰银宣 `#ECEEEB` 和雾山承托障碍团；`bone-filter` 用暖骨白 `#F7F2E6` 做机制近景；`celadon-scroll` 用青灰 `#EBF0EC` 做水系俯视；`ivory-desk` 用暖米白 `#F8F4EA` 和窗光做案头对照。远山只用于第一个空间；45–50% 留白是布局目标，不用把纸纹或空气透视算作图解。

| 原语 | 配置与时间约定 |
|---|---|
| `drawInkWashClot(ctx, x, y, radius, t, opts)` | 可选 `label/color/alpha/seed/spread`；不传文字即可画叠影和回流。 |
| `drawInkFilterGate(ctx, rect, leftItems, rightFocus, progress, t, opts)` | `rect` 是 `{x,y,w,h}`；节点 `x/y` 相对矩形、`r` 相对短边。`opts.leftLabel`、`rightFocus.label` 可替换；`rightFocus.mark` 控制勾。`progress=0` 只有旧墨输入，接触后依次筛线、扫除、焦点；返回各阶段进度供日志使用。 |
| `drawInkDualRiverTopology(ctx, rect, topBranch, bottomBranch, progress, t, opts)` | 支路 `label/color/labelX/labelY` 可替换；上游 `count` 控制细流数，下游 `x/y/r` 定目标圈。`progress` 控制首尾生长，`t` 控制独立水流，不推动镜头。 |
| `drawInkBrushWipeTransition(ctx, w, h, progress, outgoing, incoming, opts)` | 两个回调各绘完整空间并使用传入的上下文。`0/1` 仅调用端点所属场景；中间用离屏裁片与飞白墨缘，`reverse/color/seed` 可变；无 OffscreenCanvas 时用直接裁片。字幕在转场完成合成后再画。 |
| `drawInkBeforeAfterSeal(ctx, rect, oldGlyph, headline, sealText, progress, t, opts)` | 主进度控制划除及标题；调用方可单独传 `sealProgress/sealAge` 绑定接触与衰减。旧字、标题、落章均可换词，位置默认按矩形百分比。 |

- **严格等比刚体缩放（硬纪律）**：所有入场与呼吸动效锁死 `scaleX === scaleY`，绝不压扁头盔与面罩；微幅东方呼吸倾角限制在 `±2.5°` 内。
- **克制出场、零连续相邻**：全片仅在 **30%–50%** 有叙事表演价值的关键镜出场（例如 6 镜中仅 S1 / S3 / S6 出场，0 连续），严禁每镜角落站桩。
- **双演出模式**：
  - `mode: 'rock-stand'`（默认）：稳立于青苔墨石台座或宣纸地面，配极淡柔和墨影；
  - `mode: 'scroll-peek'`：依托 `anchors.ledge`（`P6_peek_scroll` 实测 `y = 0.914`）双臂轻抵卷轴顶边、两只圆胖手指自然微微搭压卷轴上沿探头。
- **7 姿势枯笔焦墨芽仔已正式入库（`ip/yazai/style-ip.json`）**：含 `stand`（正面站立笑眼）、`P1_point_scroll`（指引手势）、`P2_step_rock`（踏石招手）、`P3_ponder_ink`（沉思托腮）、`P4_idea_seal`（星眼举指悟道）、`P5_approve_zen`（赞许竖大拇指）、`P6_peek_scroll`（扒卷探头，已由 `neo-ink-ip.mjs` 精修去除臂外侧多余水平黑线须）。全套 7/7 单连通 0 孤岛、0 透明脏 RGB、0px 亮/暗/品红底白晕、6/6 全身膝环实心 `alpha=255`、7/7 `visor.rot: 0`；无 PNG 时仍保留内置水墨代码芽仔回退。

## 4. 四转场、混合实拍画框与专用工具链

- **四转场自动轮换（同种不连 3 次）**：`ink-wash`（水墨晕染）、`scroll-unroll`（画卷舒展）、`mist-drift`（云烟轻拂）、`seal-stamp`（朱砂定章）。
- **混合实拍宣纸画框（`library/styles/_shared/hybrid-media.js`）**：`style: 'neo-ink-editorial'` 为 `MediaFrame` 提供温润宣纸装裱托底 + 极细双层墨线框 + 朱砂小印角标 + 柔和纸影；为 `PresenterCamera` 提供雅致宣纸圆角/卷轴竖框 + 细墨线描边 + 淡墨柔影。
- **专用工具链**：
  - `library/tools/neo-ink-ip.mjs`：1024px 全分辨率去底与颜色去污染、封闭背景孔清理、`trimPeekLedgeWhiskers` 扒卷臂外水平黑线须精修与台沿基线标定、精细枯笔水墨外轮廓与浅米白机身保护、石绿嫩芽与双膝环实心保护（`alpha=255`）、0 孤立岛/0 透明脏 RGB、`visor.rot: 0` 面罩与锚点标定；
  - `library/tools/render-neo-ink-abc.mjs`：A/B/C 三款水墨芽仔 `3×2`（上排宣纸亮景 × 下排暮墨暗景 + 底部边缘洁净度检查）高清实景对照板渲染器。
