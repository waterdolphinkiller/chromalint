# ChromaLint

> **细化前，先给画面做次色彩体检。**  
> *本地优先、NDA 安全的 2D 角色与游戏美术色彩诊断与生产工作台。*

<p align="left">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/代码协议-Apache--2.0-blue.svg" alt="代码协议: Apache-2.0"></a>
  <a href="./registry/LICENSE-CONTENT"><img src="https://img.shields.io/badge/社区包协议-CC--BY--4.0-green.svg" alt="社区包协议: CC-BY-4.0"></a>
  <img src="https://img.shields.io/badge/隐私安全-本地优先_%7C_零上传-4CAF7D.svg" alt="隐私安全: 本地优先 零上传">
  <img src="https://img.shields.io/badge/技术栈-TypeScript_%7C_WebGL2_%7C_OKLab-7A8F9E.svg" alt="技术栈: TypeScript WebGL2 OKLab">
</p>

**[English](./README.md)** · **[简体中文](./README.zh-CN.md)** · **[社区包制作指南](./docs/PACK_AUTHORING.md)** · **[更新日志](./CHANGELOG.md)** · **[架构契约](./docs/CONTRACTS.md)**

---

## 工作台实机预览

| 角色配色实验室 — 实时 OKLab 体检与脉动诊断图钉 | 游戏美术实验室 — 双层拖拽与实时剪影融景光晕 |
| :---: | :---: |
| ![角色配色实验室实机截图](./docs/screenshots/character-lab-triage.png) | ![游戏美术实验室双层剪影实机截图](./docs/screenshots/game-art-dual-layer.png) |

<p align="center">
  <img src="./docs/screenshots/export-hub-lut.png" alt="生产导出中心 — 1D 换肤 LUT 与 Godot 4 / Unity URP 着色器" width="82%">
  <br>
  <em>生产导出中心 — 1D 阵营换色 LUT、Godot 4 / Unity URP 着色器与 33 阶 3D LUT 导出</em>
</p>

---

## 为什么做 ChromaLint？

许多色彩硬伤在铺色与色稿阶段就能发现，却往往拖到细化数小时后才暴露：缩略图下直接消失的等明度粘连轮廓、直接叠黑导致的脏灰暗部、高彩度配饰抢走视觉焦点，或是游戏角色 Sprite 融进背景、在色觉障碍（CVD）视角下难以辨认。

**ChromaLint** 将确定性的感知色彩光学诊断直接带到你的本地画布与 CI 流程中，**全程零云端上传**：

- **100% 本地优先与 NDA 安全**：所有 OKLab 色彩计算、WebGL2 调色渲染、选区分割、PSD 铺色图层提取与诊断均在浏览器或本地 Node.js CLI 内运行——不上传原图、无需账号、支持离线 PWA 使用。
- **确定性 OKLab 光学诊断**：基于纯 TypeScript 的 OKLab/OKLCH 感知空间引擎（Multi-Otsu 明度分组、Scharr 等明度轮廓粘连检测、彩度显著性雷达、60-30-10 K-means++ 色彩配比、暗部色相偏移与浑浊度检测、色域凸包与和谐度拟合、前景/背景双层剪影分离度）。
- **60fps 实时交互式修复**：非破坏性 WebGL2 调色管线（不支持 WebGL2 时自动降级 Canvas2D），配合独立 Web Worker 诊断与 `<2ms` 脏矩形局部蒙版更新。
- **直通生产管线**：一键回流至 **Photoshop**、**Clip Studio Paint**、**Aseprite**、**Godot 4** 与 **Unity URP**——支持 `.ase` / `.aco` / `.gpl` / `.tres` / CSS / Design Tokens、索引 PNG 重映射、1D 阵营换色 LUT + Shader，以及 `.cube` / Godot 4 / Unity URP 3D LUT 导出。

---

## 核心功能亮点

ChromaLint 将高频创作场景解耦为**两大专属实验室**，共用同一套确定性色彩引擎：

### 1. 角色配色实验室（Character Color Lab）
- **10 秒色彩急诊病例**：内置 4 个无需上传素材的程序化教学病例（`case-merged-hair-collar`、`case-neon-accessory-hijack`、`case-muddy-greyscale-shadow`、`case-sprite-background-melt`），即开即练。
- **OKLab 明度分组与等明度粘连检测**：Multi-Otsu 三分/五分明度视图 + Scharr 等明度边界检测，精准标出灰度下“粘在一起”的发丝/领口/服饰轮廓。
- **视觉显著性雷达与 60-30-10 配比条**：多尺度彩度显著性热力图、焦点竞争指数（FCI）及 K-means++ 主/辅/点缀色面积占比条。
- **交互式色域遮罩透镜（Gamut Mask）**：OKLab `(a, b)` 色度轮盘实时叠加画面色域凸包、sRGB 边界、色彩和谐模式拟合与交互式色域遮罩约束。
- **A–H 变体矩阵与盲测 A/B 淘汰赛**：最多分叉 8 套非破坏性配色方案（`A`–`H`）同屏对比，或开启打乱编号的**盲测 A/B 淘汰赛**（支持导出单文件离线 HTML 盲投页，方便发给甲方或主美盲选）。
- **铺色选区与 PSD 图层直读（L1 + L2）**：OKLab 吸管软选区、OKLab 魔棒泛洪填充、`<2ms` 脏矩形蒙版画笔/橡皮擦，以及 **PSD 铺色图层提取**（通过 `ag-psd` 自动提取最多 16 个可见非空图层）。
- **色板导出与体检卡片**：导出 `.ase` / `.aco` / `.gpl` / `.tres` / CSS / Design Tokens JSON、1D 换色 LUT、索引 PNG 重映射，以及带诊断戳记的 **9:16 竖屏与 16:9 横屏前后对比体检卡（Triage Card）**。

### 2. 游戏美术色彩实验室（Game Art Color Lab）
- **双层可拖拽“背景 + 角色/UI”剪影分离舞台（`<8ms`）**：加载背景与前景 Sprite/UI 后直接拖拽与缩放，`<8ms` 实时反馈轮廓周长 `ΔL` 分离度与融景风险光晕。
- **同步色觉障碍（CVD）与 15% 眯眼小窗**：同步监看红色盲（Protanopia）、绿色盲（Deuteranopia）、蓝色盲（Tritanopia）、低色域 TN 65% sRGB、强光眩光与 15% 缩略图眯眼可读性。
- **6 套游戏氛围主色调键（Mood Keys）**：一键切换确定性 OKLab 氛围预设（清晨冷雾 `morning-cool`、正午硬光 `noon-hard`、黄昏暖金 `dusk-warm-gold`、雨夜霓虹 `rainy-neon`、雪地漫反射 `snow-diffuse`、诡谲血月 `eerie-blood-moon`），实时预览与 3D LUT 导出严格一致。
- **三路光影与暗部色相偏移**：暗部 / 中间调 / 高光独立 OKLab 调色，搭配保明度色域裁切（`gamutClipPreserveL`），彻底告别死黑与灰脏暗部。
- **引擎直用 3D LUT 与 1D 换色 Shader**：一键导出 33 阶 Adobe `.cube`、**Godot 4 水平条带 3D LUT PNG**、**Unity URP 翻转绿轴条带 3D LUT PNG**，以及可直接粘贴使用的 Godot 4（`.gdshader`）和 Unity URP（`.shader`）1D 阵营换色着色器。

### 3. 生态扩展、工作流与隐私保护
- **可选自带 AI 教练（BYO AI，`Sanitized JSON-Only`）**：支持接入 OpenAI、Gemini、Claude 或本地 **Ollama**；Schema 层强制锁定 `privacyMode: "sanitized-json-only"` 与 `containsRawPixels: false`，**绝不发送任何像素数据**。未填写密钥时自动使用内置确定性离线色彩教练。
- **可视化 Pack Studio 与离线社区包库**：内置 **15 个 CC-BY-4.0 离线社区包**（7 个风格规则包、4 个 10 秒病例包、4 个阵营/生态包），并提供可视化 Pack Studio 供画师零代码制作与分享包。
- **主播 / 教学模式（Streamer Mode）**：一键录制“原图 → 诊断叠加 → 调色修复”三步讲评快照，直播改图或课堂演示瞬间切换。
- **无头 CLI 命令行**：在本地终端或 CI 流水线中运行色彩质检（`check`）、社区包校验（`validate-pack`）与 3D LUT 导出（`export-lut`）。
- **多语言界面**：内置 **简体中文 / English / 日本語** 完整界面与多语种社区包元数据。

---

## Monorepo 目录架构

| 目录 | 包名 | 运行环境 | 核心职责 |
| :--- | :--- | :--- | :--- |
| `packages/pack-schema` | `@chromalint/pack-schema` | Node / Worker / 浏览器（无 DOM 依赖） | 基于 Zod 的严格 Schema 与 `validatePack`/`parsePack`：覆盖风格包、病例包、阵营包、脱敏诊断报告、蒙版图集、项目快照与索引清单 |
| `packages/color-core` | `@chromalint/color-core` | Node / Worker / 浏览器（无 DOM 依赖） | 纯 TS OKLab/OKLCH 转换、`gamutClipPreserveL`、CVD 模拟、Multi-Otsu 明度分组、Scharr 等明度轮廓粘连、显著性、60-30-10 K-means++、暗部诊断、色域凸包与双层剪影分离 |
| `packages/palette-io` | `@chromalint/palette-io` | Node / Worker / 浏览器（无 DOM 依赖） | 纯 TS RGBA/索引 PNG 编解码、`.ase`/`.aco`/`.gpl`/`.tres`/CSS/Design Tokens 编解码、1D 换色 LUT + Godot 4/Unity URP 着色器、3D `.cube`/Godot/Unity URP LUT 导出 |
| `packages/rule-engine` | `@chromalint/rule-engine` | Node / Worker / 浏览器（无 DOM 依赖） | 将 `@chromalint/color-core` 指标与风格包比对，输出脱敏 `DiagnosticReport`（`containsRawPixels: false`）、6 套氛围键与 4 套程序化病例 |
| `packages/cli` | `@chromalint/cli` | Node `>= 20` | 无头本地 CLI：单图/批量色彩体检（`check`）、CI 退出码、社区包校验（`validate-pack`）与 3D LUT 导出（`export-lut`） |
| `apps/web` | `@chromalint/web` | 浏览器（Vite + React + WebGL2 + Web Worker） | 本地优先的角色配色实验室与游戏美术色彩实验室交互工作台 |
| `registry/` | *（CC-BY-4.0 JSON 社区包）* | 静态 JSON | 社区 `style-packs/`（7）、`case-packs/`（4）、`faction-packs/`（4）与 `index.json` |

完整契约定义请参阅 [`docs/CONTRACTS.md`](./docs/CONTRACTS.md) 与 [`docs/WEB_CONTRACTS.md`](./docs/WEB_CONTRACTS.md)。

---

## 快速开始

### 环境要求
- **Node.js** `>= 20`
- **pnpm** `>= 9`

### 本地安装与启动

```bash
# 1. 安装工作区全部依赖
pnpm install

# 2. 启动本地优先 Web 工作台（默认 http://localhost:5173）
pnpm dev
```

### 构建、类型检查与测试

```bash
pnpm build              # 构建全部核心包（生成 dist/ 导出产物）与生产版 Web 应用
pnpm typecheck          # 全仓库严格 TypeScript 检查
pnpm test               # 运行每个包的 Vitest 单元测试与集成测试
pnpm test:workspace     # 通过统一 vitest.workspace.ts 运行测试
pnpm --filter @chromalint/web test:e2e  # 运行真实浏览器 Playwright 端到端冒烟测试
```

---

## CLI 命令行用法

先在仓库根目录执行一次 `pnpm build`，随后即可直接使用 `node packages/cli/dist/bin.js`（或安装链接后的 `chromalint`）：

```bash
# 运行内置 10 秒程序化色彩急诊病例
node packages/cli/dist/bin.js check --demo case-merged-hair-collar

# 按指定风格包检查角色立绘并输出脱敏 JSON 报告
node packages/cli/dist/bin.js check ./assets/hero.png --mode character --pack anime-cel-pastel --format json

# 游戏美术双层剪影与色觉障碍检查（存在 warning 即让 CI 失败）
node packages/cli/dist/bin.js check ./sprites/knight.png --bg ./scenes/dungeon.png --pack tactical-shooter-readability --fail-on warning

# 批量检查整个 PNG 目录并输出 Markdown 报告
node packages/cli/dist/bin.js check ./sprites/ --mode game --format markdown --fail-on error

# 使用严格 Zod Schema 校验 registry/ 下的全部社区包与 index.json
node packages/cli/dist/bin.js validate-pack registry

# 导出氛围键 3D LUT（Adobe .cube / Godot 4 条带 PNG / Unity URP 翻转绿轴条带 PNG）
node packages/cli/dist/bin.js export-lut --mood dusk-warm-gold --format cube --out ./out/dusk.cube
node packages/cli/dist/bin.js export-lut --mood rainy-neon --format godot --out ./out/rainy-godot-lut.png
node packages/cli/dist/bin.js export-lut --mood eerie-blood-moon --format unity --out ./out/bloodmoon-unity-lut.png
```

> **提示**：根目录 `pnpm cli <参数>` 会在 `packages/cli` 目录下执行（相对路径需写成 `../../registry`）。在仓库根目录直接运行 `node packages/cli/dist/bin.js` 则直接按当前工作目录解析路径。

**CI 退出码**：`0` = 通过阈值 · `1` = 诊断错误或包校验未通过 `--fail-on` 阈值 · `2` = 参数错误或文件读写异常。

---

## 配置与隐私保障

运行所有光学诊断、WebGL2 调色、色板/LUT 导出与 CLI 质检均**无需任何配置或 API Key**。

- **可选 BYO AI（Web 端）**：可在设置抽屉中填入 OpenAI、Gemini、Claude 或本地 Ollama 地址。密钥默认仅保存在浏览器**会话内存**中（`rememberKey: false`），关闭标签页即销毁；仅当用户主动勾选记住时才写入本地存储。
- **可选环境变量（`.env.example`）**：如需预设本地或 BYO AI 参数，请复制 [`.env.example`](./.env.example) 为 `.env.local` 并填入相应变量（`CHROMALINT_AI_ENDPOINT`、`CHROMALINT_AI_MODEL`、`CHROMALINT_AI_API_KEY`、`CHROMALINT_AI_PRIVACY_MODE=sanitized-json-only`）。请勿提交 `.env.local` 或任何私密密钥。
- **Schema 级硬性脱敏**：每一份 `DiagnosticReport` 均经 `DiagnosticReportSchema` 强校验：
  - `privacyMode: "sanitized-json-only"`
  - `containsRawPixels: false`
  - 仅包含数值光学指标、风格阈值与匿名区域标签，**绝不携带**原图像素、Base64 图片或本机绝对路径。

---

## 社区包投稿与参与贡献

欢迎画师、独立开发者与技术美术分享自己的风格包、10 秒病例包或阵营换色包：

- **画师零代码投稿（无需懂 Git）**：在 ChromaLint 内置的 **Visual Pack Studio** 中导出 `.pack.json`，直接打开 [社区包投稿表单](./.github/ISSUE_TEMPLATE/pack-submission.yml) 粘贴提交，维护者会为你完成校验并保留完整的 **CC-BY-4.0** 署名与主页链接。
- **开发者 Pull Request 贡献**：请参阅 [`docs/PACK_AUTHORING.md`](./docs/PACK_AUTHORING.md) 与 [`CONTRIBUTING.md`](./CONTRIBUTING.md)。
- 参与社区交流前请先阅读 [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md)。

---

## 双协议说明

ChromaLint 采用清晰的代码/内容双协议，兼顾商业友好与社区画师署名权益：

- **源代码（`packages/**`、`apps/**`、脚本与文档）**：采用 **[Apache License 2.0](./LICENSE)** 开源。
- **社区包库（`registry/**`）**：采用 **[Creative Commons Attribution 4.0 International (CC-BY-4.0)](./registry/LICENSE-CONTENT)** 协议。每个包均包含机器可读的 `author` 署名字段（`name`、`handle` 及可选作品集 `url`）。

---

## 路线图（实验性 / Post-v1.0）

- **端侧 WebGPU SAM2 点提示分割**：计划在 v1.0 之后以严格用户授权 + OPFS 本地缓存方式提供实验性支持；v1.0 当前专注零下载、100% 确定性的 L1 OKLab 柔选、L2 OKLab 魔棒、脏矩形蒙版画笔与 `ag-psd` 平涂图层直读。
- **引擎 LUT 验证工程**：仓库内置 [`examples/godot4-lut-verify/`](./examples/godot4-lut-verify/) 与 [`examples/unity-urp-lut-verify/`](./examples/unity-urp-lut-verify/) 最小验证示例。
