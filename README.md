# Calgary 社区观察 · Calgary Census Map

互动卡尔加里社区地图，在电脑和手机上都可切换两个视图：

- **社区构成**：一圈呈现一个社区中已勾选人口类别的构成，灰色为其余类别；可叠加蓝、黄、红收入底图。详情用条形图对照社区与全市占比。
- **分布对比**：按人口占比给社区着色。电脑和手机均使用一张大地图，在已选人群之间切换；共用固定色阶，并保留地图位置和缩放。

族群通过可搜索的普通复选框选择，初始不选任何人群，按需选择一个或多个人口群体；“常用五类”可一键选择全市人数最多的五个可见少数族裔类别。支持全部 13 个原始普查分类，移除了旧版“关注社区”快捷栏。搜索、社区链接、收入资料及来源说明仍可使用。

“社区构成”的“地图图层”提供普通复选框：**道路与铁路底图、社区标注、CTrain、地理地标**。线路与地标只用于社区构成，分布对比保留轻量底图和人口热度。社区名统一大写，详情保留原始名称；名称随缩放逐步显示并避开重叠，悬停提示展示社区名称与统计数据。机场、公园及邻近原住民保留区以柔和底色提供参照，站点随放大逐步展开。

语言和外观各有 **跟随系统** 选项，也可手动选择中文、English 或白天、夜间。首次访问按浏览器语言及系统明暗偏好显示；手动选择会保存在本机。语言切换涵盖界面、统计资料、站点说明及数据口径，地名保留官方名称。明暗切换会同步调整界面与地图地理底色，人口分类和收入色阶保持相同含义。切换不会重置地图位置、已选社区或人口群体。

- 分享地图：<https://curtisatiwatt.github.io/calgary-census/>
- 源码：<https://github.com/curtisatiwatt/calgary-census>

使用 **Vite + 原生 JavaScript + Leaflet 1.9.4**，依赖版本由 `package-lock.json` 锁定。社区统计、边界和道路／水域底图随网站托管，不需要 API key、数据库或外部地图瓦片服务。

电脑端地图铺满浏览器，左侧菜单可展开或收起。语言、外观和数据说明都能从侧栏直接打开。鼠标悬停会勾勒社区边界并显示统计；点击社区会保留选中边界并打开左侧详情。侧栏的详情按钮只收起或展开面板，选中状态不变；X 或 Esc 会关闭详情并取消选中（Esc 每次只退一层：先关站点弹窗或已打开的面板，再取消选中）。没有选中社区时，地图不会高亮任何社区。图例在电脑端常驻地图左下角，可收起为“图例”按钮；定位或选中社区时地图会避开图例卡片，窗口较窄时卡片自动收窄、不遮挡右下角的地图按钮；“分布对比”的切换器旁显示当前序号（如 1 / 5）和该人群的全市占比。

键盘用户按 Tab 进入地图后，方向键在相邻社区之间移动（地图随之平移），Enter 或空格选中社区；全部社区在每张地图上只占一个 Tab 位置。开启 CTrain 后，所有车站同样只占一个 Tab 位置：方向键在车站之间移动，Enter 或空格打开站点信息并把焦点移入弹窗，Esc 关闭后焦点回到该车站。按 Tab 落到已被拖出画面的社区时，地图会把它移回视野。

道路名称按当前可见路段定位，放大后逐步显示主要道路、河流水域和少量重点地标；它们参与标注避让，避免远景挤满文字。地理补充仅用于社区构成。

手机与电脑使用相同的社区搜索框。搜索结果会把名称里匹配到的部分加粗；按社区代码搜到时，在结果里标出该代码。手机右上角的“菜单”可切换视图、选择人口群体、开关收入底色或地图图层，也可打开数据说明和调整语言或外观。菜单与说明页的导航固定，滚动后仍可返回或关闭。

点选社区会打开半屏详情。拖动灰色横条可切换摘要、半屏或接近全屏，点右侧 X 可完全关闭并取消选中。点选另一社区会重新打开半屏。选择人口群体，或在社区构成中开启收入底色或轻轨后，手机可点地图上的“图例”查看当前符号与色阶。

手机和平板隐藏 +/−，使用手势缩放；手机“全市”仅在详情完全关闭时出现。电脑保留右下角缩放控件。

首次打开会显示道路、河流和社区名称。人口群体、收入底色、轨道交通及地理地标默认关闭。第一次访问且链接没有指定社区、人群、收入底色或分布对比时，地图上有一行提示，说明可以点选社区或先选择人群；提示不拦截点击，在第一次选择或使用页头、导航栏后消失，并在本机记下，不再出现。收入着色用于“社区构成”，“分布对比”用颜色表示人口占比。

## 本地运行

使用 Node.js 22.12+ 或 24 LTS，在仓库目录执行：

```sh
npm ci
npm run dev
```

打开终端显示的 Vite 地址，默认 <http://localhost:5173>。修改源码后自动更新。开发服务器只监听本机；要用手机等同一网络的设备测试，运行 `npm run dev -- --host`。

检查、构建与预览生产版本：

```sh
npm run format:check
npm run check
npm run build
npm run preview
```

`npm run check` 运行单元测试和三套数据校验。端到端冒烟测试在桌面和手机（Pixel 7）尺寸下打开生产构建，第一次运行前需安装浏览器：

```sh
npx playwright install chromium
npm run test:e2e
```

代码格式由 Prettier 统一，提交前可运行 `npm run format`。`index.html` 和发布数据不参与格式化：页面文字由翻译表逐字匹配，数据文件带有指纹。

样式按职责分为 `src/styles/` 下四个文件，按 base → mobile → desktop → map 的顺序载入（地图样式最后载入，同等优先级时覆盖外壳样式）。手机与电脑的规则分别放在互斥的媒体查询里（≤760px / ≥761px），不会互相覆盖；地图上显示的内容无论属于哪种布局都放在 `map.css`。新增规则时先确定它属于哪个文件，同一文件内越靠后的规则优先。

界面的灰色、文字和强调色都取自 `base.css` 开头的中性灰阶 `--grey-NN`（数字是 OKLCH 明度的百分比，`--grey-23` 即正文墨色）；`--ink`、`--muted`、`--accent`、`--focus` 等语义变量指向其中的某一级，夜间主题只是换用另一级。阴影和半透明层无法引用变量，写成同一级灰加透明度的字面值。新增界面颜色时从灰阶里取，不要再写新的色值。地图上绘制的颜色（底色、收入与占比色阶、圆环、道路、水域、轨道线、标注，以及图例里对应的色块）不属于灰阶，调整界面配色时不应改动。

界面图标统一为内联 SVG 线条图标（24 格，与导航栏同一套），不使用 ⌕、×、↗ 这类文字符号，因为它们在各系统上字形不同；跟在文字后面的箭头、搜索框的清除按钮和复选框的勾用 `--icon-*` 遮罩绘制，颜色随周围文字。复选框由样式表绘制，各系统外观一致，强制颜色模式下恢复原生控件。动效的时长和缓动取自 `base.css` 的 `--motion-*` 与 `--ease-out` 变量：颜色过渡 140ms，面板与对话框淡入 200ms；系统开启“减少动态效果”时由同一文件里的规则全部关闭，新增动效不要绕过它。

圆角只用四档，取自 `base.css` 的 `--radius-control`（8px，输入框与小控件）、`--radius-tile`（12px，选项块与按钮）、`--radius-card`（16px，浮动卡片与面板）和 `--radius-sheet`（22px，手机上的底部面板与菜单）；色块、条形图这类 2–4px 的细小圆角、品牌标记和手机上的胶囊形控件保持各自的形状。浮在页面之上的面板、搜索结果和提示框共用 `--shadow-raised`，手机上的浮动控件共用 `--mobile-shadow`。相互对照或随选择变化的数字（人口、收入、图例刻度）使用等宽数字；对比视图的翻页条除外，数字变宽会推动两侧的按钮。可滚动的面板、数据说明和电脑端详情在还有内容的一侧边缘渐隐，由样式表里的滚动时间线驱动，不依赖脚本；不支持滚动时间线的浏览器保持原样，系统开启“减少动态效果”时也不显示。

状态之间的切换是连续的，不是一帧换完。关闭的面板、对话框、搜索结果、详情卡和手机底部面板按打开的反方向离场（`--motion-exit` 140ms，手机面板 180–200ms）；关闭本身仍是即时的，`src/leaving.js` 只让它的画面多留一会儿并标上 `data-leaving`，哪些表面离场、怎样离场由样式表决定，所以对话框的版式规则写成 `:is([open], [data-leaving])`，新增对话框时照此写。切换视图时两张地图原位交叉淡入（镜头相同，只有着色在变），导航栏的高亮块滑到被选中的标签（`src/glide.js`）；开关收入底色或在分布对比里翻页时，社区颜色在 220ms 内过渡，色值不变。搜索选中社区、“定位”和“全市”会让镜头飞过去（0.3–0.6 秒，终点与直接跳转相同），途中圆环和地名隐去，并按设备快慢补画地图；打开页面时的链接跳转和键盘在社区之间的移动仍是即时的。系统开启“减少动态效果”时以上全部关闭：样式表里的由同一条规则关闭，脚本里的（离场、高亮滑动、镜头飞行）各自检查该设置，新增脚本动效也要检查。

生产预览默认 <http://localhost:4173>。开发和生产预览都使用 Vite，运行项目只需 Node.js。`dist/` 是自动生成的构建结果，不能在里面修改源码。不要直接双击 HTML 文件。

Vite 使用相对资源路径，兼容 GitHub Pages 的 `/calgary-census/` 子目录。

### 分享链接

地址的 `#` 部分保存当前视图，复制链接即可分享同一画面，例如 <https://curtisatiwatt.github.io/calgary-census/#ASP?view=compare&groups=south_asian,chinese&compare=chinese&income=1&layers=transit>：

| 参数 | 含义 |
| --- | --- |
| `#ASP` | 选中的社区代码；只有代码的旧链接仍可直接定位 |
| `view=compare` | 打开“分布对比”（省略为“社区构成”） |
| `groups=…` | 已选人口群体，逗号分隔 |
| `compare=…` | 分布对比中当前显示的人群（省略为第一个） |
| `income=1` | 开启收入底色 |
| `layers=transit,landmarks` | 开启 CTrain 或地理地标 |
| `hide=roads,labels` | 关闭默认显示的道路与铁路底图或社区标注 |

无法识别的社区、人群或图层会被忽略。带参数的链接会完整还原画面：其中没有社区代码就表示不选中任何社区。

## GitHub Pages

仓库 **Settings → Pages → Build and deployment → Source** 应为 **GitHub Actions**。工作流 **Check and deploy Calgary map** 分两步：`verify` 在每个 pull request 和推送上执行 `npm ci`、格式检查、`npm run check`、`npm run build` 和端到端测试；只有 `main` 通过后，`deploy` 才把 `dist/` 发布到 Pages。也可手动运行该工作流。

源码、校验脚本及审计清单不会被当作网站页面发布。页面不再展示源码入口；官方数据来源和第三方许可继续保留。

## 文件结构

| 文件 | 用途 |
| --- | --- |
| `index.html` | 页面结构与数据说明对话框 |
| `src/main.js` | 地图、搜索、图层、详情、分布对比、键盘操作与分享链接 |
| `src/data.js` | 先载入首屏所需的社区数据；道路、铁路在后台载入，CTrain 与地标在首次开启时载入 |
| `src/context-layers.js` | 道路、水域、铁路、CTrain、公园与地标图层及其标注（装饰图层用 Canvas 绘制） |
| `src/label-placement.js` | 道路、水域标注的可见锚点与道路优先级 |
| `src/community-highlight.js` | 悬停、键盘焦点与选中社区的独立轮廓图层 |
| `src/map-tooltip.js` | 每张地图唯一的提示框，防止拖动时提示堆叠 |
| `src/first-hint.js` | 首次访问时地图上的一行提示：何时显示、何时消失、在本机记住 |
| `src/leaving.js` | 关闭后的离场：让刚关闭的面板或对话框的画面多留一会儿，由样式表淡出 |
| `src/glide.js` | 视图标签之间滑动的高亮块 |
| `src/map-utils.js` | 收入分档、搜索、格式化、分享链接解析等纯函数 |
| `src/population-utils.js` | 人口占比、完整构成、浅色与深色共享色阶、环形图纯函数 |
| `src/i18n.js` | 中英文字典、带参数的语句（`t('key', { … })`）与语言偏好 |
| `src/theme.js` | 白天／夜间与跟随系统 |
| `src/desktop-ui.js` | 电脑端侧栏、详情面板与常驻图例 |
| `src/mobile-ui.js` | 手机浮动控件、菜单、图例与动态布局 |
| `src/community-sheet.js` / `src/community-sheet-utils.js` | 手机社区面板三档拖动、滚动衔接与键盘操作 |
| `src/styles/base.css` | 设计变量、基础样式，以及各布局共用的界面组件（页头、搜索、视图控件、面板、详情、对话框）及其夜间样式 |
| `src/styles/map.css` | 地图上的一切：Leaflet 覆盖样式、社区／道路／水域／站点／地标标注、构成圆环、提示框、地图控件与图例，含响应式和夜间样式 |
| `src/styles/mobile.css` | 手机外壳（≤760px）：浮动控件、菜单与图例面板、筛选对话框、可拖动的社区面板 |
| `src/styles/desktop.css` | 电脑外壳（≥761px）：导航栏、浮动详情面板、搜索框与切换器、常驻图例卡片 |
| `public/data/communities.geojson` | 313 个区域的边界、统计和来源 |
| `public/data/population-groups.json` | 206 个社区及全市的 13 类人口原始人数、原公布占比与分母 |
| `public/data/metadata.json` | 年份、统计口径定义、全市值和数据来源（数据说明直接读取这些字段） |
| `public/data/basemap.geojson` | 官方主要道路和水域几何 |
| `public/data/railways.geojson` | 非轻轨铁路，随道路底图显示 |
| `public/data/geographic-context.geojson` | 机场、公园及邻近保留区边界 |
| `public/data/ctrain-operating.geojson` | 官方 Red/Blue Line 走线及运营站点 |
| `public/data/ctrain-green.geojson` | Green Line 在建、规划走线及站点，均为未运营 |
| `public/data/orientation-landmarks.geojson` | 少量有官方来源的定位地标点 |
| `public/apple-touch-icon.png` | 添加到 iPhone／iPad 主屏幕时的图标，与标签页图标同一图形 |
| `public/licenses/leaflet.txt` | Leaflet 许可证 |
| `tests/*.test.js` | 单元测试（`node --test`）：分档、搜索、分享链接、人口构成、翻译覆盖、主题、语言、提示框、首次提示、离场、标签高亮、轮廓、标注与手机面板 |
| `tests/e2e/smoke.spec.js`、`playwright.config.js` | 桌面与手机端到端冒烟测试 |
| `scripts/validate-data.mjs` | 社区与底图指纹、覆盖、坐标、来源与显示点校验 |
| `scripts/validate-population-data.mjs` | 人口分类、来源、覆盖、取整差异和原华人人数一致性校验 |
| `scripts/validate-geography.mjs` | 交通、铁路、地理背景与定位地标的指纹、坐标、站点和线路状态校验 |
| `scripts/round-coordinates.mjs` | 把发布几何坐标统一为 5 位小数（约 1 米）并自检 |
| `scripts/update-integrity.mjs` | 有意更新数据后，附原因记录新指纹 |
| `scripts/extract-population-groups.py` | 从官方 PDF 文本重建人口快照 |
| `scripts/build-ctrain-operating.py`、`scripts/build-ctrain-green.py`、`scripts/build-geographic-context.py` | 从官方来源重建交通与地理图层 |
| `data/audit/data-integrity.json`、`data/audit/geography-integrity.json` | 发布数据的 SHA-256、字节数与变更记录 |
| `data/audit/*-audit.json`、`data/audit/orientation-landmarks.json` | 各数据集的来源、处理方法、限制与一致性审计 |
| `.github/workflows/pages.yml` | 检查、构建、端到端测试与 GitHub Pages 部署 |

## 数据口径

- 收入为 **2021 年人口普查中的 2020 年税前私人住户收入中位数**，单位 CAD，非当前收入。全市中位数为 **$98,000**。“住户”包括单人、家庭和合住者，不只统计有孩子的家庭。
- 人口、类别人数、原公布比例、儿童比例及平均住户人数均保留市府社区档案的原始公布值。人口指私人住户居民，不包括集体住所居民。
- 新人口视图使用 Visible Minority（Racialized Population）的 13 个互斥分类，**不是国籍、出生地或可重复选择的祖籍分类**。Chinese 不等于中国国籍、中国出生或普通话使用者；“非可见少数族裔”包含原住民等人口，**不能标作白人或欧洲裔**。菲律宾裔与东南亚裔等原始分类分别呈现，不把上位分类与子类相加。
- **详情及分布图占比 = 类别人数 ÷ 同一人口表的私人住户人口**，显示一位小数，因此可能与旧版直接显示的整数百分比不同。原公布占比保存在 `publishedPct`。全市对照也用全市表的相同口径，不用社区加总替代。
- 普查人数经过取整，原表 13 类人数之和可能与表内人口分母存在差异。Highwood 的分类合计为 2,130、表中人口为 2,205，已核对 PDF 原页；原表未说明这一差额的具体原因，保留原值。环形图以同表人口为分母；分类合计不足时以点纹留白表示原表统计差额，不把差额并入未勾选人群。仅当分类合计超过分母时，圆环按分类合计归一化以闭合一圈，详情统计不作归一化。未勾选的类别合为灰色余项，**不代表数据缺失**。统计差额不是新增人口类别。缺失人口记录不显示环形图，并在分布图中使用灰色虚线。
- 313 个区域单元包含 223 个住宅类、43 个工业类、4 个主要公园、43 个余留分区。205 个有可用收入，206 个有华人人口数值；缺失保留 `null`，7 个明确公布的 0 保留 0。
- 全市华人人数为 **91,415（7%）**。社区取整数值之和为 91,300，不能替代全市公布值。
- 0–14 岁比例和平均私人住户人数采用档案的公布值，不以其他指标重算。收入显示名次沿用原版，并列金额的显示次序不代表统计差异。
- 整理时下载的边界与历史统计按社区代码／名称对应，未针对后续边界变化重新分配统计。Springbank、Bearspaw 等市外地区不在这套数据内。
- 数据快照整理日期：2026-11-03，不自动更新。2026 年联邦普查已完成采集，但截至此日期尚未发布结果；首批人口结果计划于 2027-02-10 发布，收入为 2027-07-14，民族文化为 2027-10-27。本图仍使用已发布的 2021 年资料。

## 数据完整性与视觉编码

社区和底图快照来自版本 `71790d2d554c3c84e2bfbf95b5647ecfd25dbceb`。社区发布数据已移除编辑撰写的 `properties.note` 字段；所有发布几何的坐标已统一为 5 位小数（约 1 米，最大缩放下不足一个像素），属性、统计值和显示点不变。变更记录见 `data/audit/data-integrity.json` 与 `data/audit/geography-integrity.json`。`npm run check` 校验当前数据的 SHA-256、字节数，以及 313 个社区显示点仍位于各自边界内。

未来若主动更新数据，应重新核对官方资料、同步元数据和审计记录，然后：

```sh
node scripts/round-coordinates.mjs public/data/<更新的文件>
node scripts/update-integrity.mjs --reason "更新原因" public/data/<更新的文件>
npm run check
```

`update-integrity.mjs` 必须附原因，并记录新旧指纹；不要仅为让检查通过而修改指纹。

收入档位保持原版：低于 60,000；60,000–79,999；80,000–97,999；98,000–124,999；125,000–149,999；150,000–199,999；200,000 及以上。缺失使用灰色和虚线边界。

环形图用于比较构成，圆的大小不表示人数。地图缩小时隐藏相互重叠的环形图，放大后显示更多；选中的社区优先显示。圆心是社区内的显示点，不是居民住址。键盘操作时有可见的焦点提示。

分布图使用固定共享占比色阶，禁止针对每个类别分别拉伸颜色范围。白天模式颜色越深、夜间模式颜色越亮，表示占比越高，不是人数更多，也不表示收入、学校质量或治安更好。可在社区详情查看实际人数。

人口快照的重建需要先从[市府社区档案](https://www.calgary.ca/communities/profiles.html)取得 PDF，并以 `pdftotext -layout` 转为对应文件名的 `.txt`。将全部档案文本放在同一目录，执行：

```sh
python3 scripts/extract-population-groups.py --source-dir /absolute/path/to/profile-texts
npm run check
```

Python 仅用于维护人员重新提取数据；开发、构建及运行网站只需 Node.js。

## 交通与地理背景

- Red Line 与 Blue Line 使用市府线路几何、官方站点及 GTFS 交叉核对的站名和线路归属。共 45 个运营站点，8 个市中心站点由两条线共用；同一站不按方向或月台重复计数。数据是整理时的静态快照，不提供实时班次或临时停运信息。
- Green Line 采用当前官方规划 GIS。实线红蓝表示运营线路，绿色虚线表示**未运营**的在建或规划线路，远期延伸另行区分。2026 年 9 月 22 日批准的市中心段沿 10 Avenue 通往 2 Street SW；最终站址仍待设计确定。北部与当前市中心方案之间尚未确定的连接不补画成既定线路。
- 铁路底图采用市府的非 LRT 铁路轨道数据，与道路共用开关；CTrain 有独立开关。
- 公园图层为官方公园／开放空间用地，不代表所有植被覆盖。机场及部分大型公园使用社区边界作为显示代理，并在来源审计中注明。保留区采用官方行政界线作地理背景，不提供界址或产权判断。
- 地理图层独立于 2021 年人口和 2020 年收入快照。着色的地理参照不代表该区域有相同口径的人口或收入数据，也不增加市外社区的普查统计。

## 来源与许可

- [City of Calgary 社区普查档案](https://www.calgary.ca/communities/profiles.html)
- [Community District Boundaries](https://data.calgary.ca/Base-Maps/Community-District-Boundaries/surr-xmvs)
- [Major Road Network](https://data.calgary.ca/Transportation-Transit/Major-Road-Network/tqjs-vnhy)
- [Cartographic Hydrology](https://data.calgary.ca/resource/47bt-eefd.geojson)
- [Calgary Transit Routes](https://data.calgary.ca/Transportation-Transit/Calgary-Transit-Routes/hpnd-riq4) 与 [GTFS](https://data.calgary.ca/Transportation-Transit/Calgary-Transit-Scheduling-Data/npk7-z3bj)
- [Green Line 官方地图](https://maps.calgary.ca/greenline/) 与 [现行市中心方案](https://www.calgary.ca/green-line/downtown-segment.html)
- [Tracks (Non-LRT)](https://data.calgary.ca/Transportation-Transit/Tracks-Non-LRT/cq6k-mmku)
- [Parks Sites](https://data.calgary.ca/Recreation-and-Culture/Parks-Sites/kami-qbfh)
- [NRCan · Aboriginal Lands of Canada Legislative Boundaries](https://open.canada.ca/data/en/dataset/522b07b9-78e2-4819-b736-ad9208eb1067)
- [Statistics Canada · 2026 普查采集完成](https://www.statcan.gc.ca/en/about/statistical-announcements/2026-09-14-exceptional-participation-2026-census)
- [Statistics Canada · 2026 普查发布时间表](https://www.statcan.gc.ca/en/census/census-engagement/community-supporter/posters/encourage-completion)

Contains information licensed under the Open Government Licence – City of Calgary and the Open Government Licence – Canada. Leaflet 许可证见 `public/licenses/leaflet.txt`。各地理来源及许可链接另见审计文件；这些第三方许可不改变项目自有代码的权利归属。
