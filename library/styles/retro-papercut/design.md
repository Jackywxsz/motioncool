# 深林纸雕剧场（Paper Diorama Theater · `retro-papercut`）

全画布手工纸雕剧场风格：以棉白暖纸（`#F5EFE4`）与牛皮厚纸（`#D8C3A5`）做剧场底板，层层套叠深松绿（`#1B4332`）与森林翠绿（`#2D6A4F`）拱门折扇，配火漆珊瑚红（`#C84B31`）、孔雀钴青（`#1F6F78`）与琥珀金黄（`#E2A03F`）三色层次，以 **12fps 手工定格** 节奏演绎立体折纸、卡槽抽拉与火漆落印。

## 1. 原创色板与字阶
- **纸底层次**：棉白暖纸 `#F5EFE4` / 叠层米卡 `#E7DCCB` / 牛皮厚纸 `#D8C3A5` / 画纸高光 `#FBF7F0`
- **剧场主景**：深松绿 `#1B4332` / 森林翠绿 `#2D6A4F`
- **双色高亮与强调**：火漆珊瑚红 `#C84B31`（配 `#FBF7F0` 字）、孔雀钴青 `#1F6F78`（配 `#FBF7F0` 字）、琥珀金黄 `#E2A03F`（配 `#1C1917` 字）
- **墨色与纸影**：暖炭墨 `#1C1917` / 次级暖灰 `#665B50` / 浅折痕灰 `#B9AB99` / 暖褐层影 `rgba(42,33,24,0.28)`
- **安全区与留白**：画布留白维持 30%–50%，大标题与小标签字阶差 ≥ 2.5 倍，严禁调用 `ctx.strokeText`。

## 2. 专属纸艺物理原语（`engine.js`）
- **多层纸雕剧场拱门与折扇背景（`drawDioramaBackdrop`）**：带刀刻压痕高光、纸纤维肌理与缓速视差。
- **立体折纸翻折展开（`drawOrigamiFoldCard`）**：卡片沿折痕中线 12fps 翻折展平，附折痕亮脊与动态折影。
- **纸雕卡槽抽拉滑出（`drawPaperSlotReveal`）**：模切牛皮纸口袋加缝线槽口，核心信息卡片自槽口抽拉滑出。
- **火漆印章定格压落（`drawWaxSealBadge`）**：花边火漆蜡印配内环浮雕，按定格拍落并附阻尼轻震。
- **三套专属转场（`planTransitions`）**：`arch-curtain`（拱门合幕）、`fan-fold-sweep`（折扇横扫）、`slot-slide-cut`（卡槽抽切），同种绝不连用 3 次。

## 3. 角色插槽、情景演绎与科普机制
- 支持 `yazai | neutral | custom | none` 四态角色插槽（对外公开包缺失 `ip/yazai` 时安全降级 `neutral` 零裂图），严格等比刚体缩放（`|scaleX| === |scaleY|`）。
- 内置 `ip/yazai/` 7 姿势剪纸芽仔资产（`stand`、`P1_present_toss`、`P2_overwhelmed`、`P3_pull_switch`、`P4_command_align`、`P5_chill_wave`、`P6_peek_approve`），兼容 `scissor-dash` 工艺说明与新纸雕舞台。
- 原生配合 `_shared/character-acting.js`（如 `pull_reveal` / `push_card` / `hold_prop`）与 `_shared/mechanisms.js`（`theme: 'retro-papercut'`）演出立体科普与小剧场。

## 4. 三画幅与渲染验收
- 原生支持 `h`（1920×1080）、`h43`（1440×1080）、`v34`（1080×1440）与 `?nosub=1`。
- 静帧与确定性验收统一使用 `library/tools/render-papercut.mjs`（跨序 `seek(t)` 3/3 逐像素一致）。
