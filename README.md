# HeartScope v0.3

在同一心动周期内比较正常传导与典型成人完全性右束支传导阻滞（RBBB）。两组均为窦性心律。两颗三维心脏、12 导联心电图、心肌形变、瓣叶和血流共用一个时钟。可离线使用，无需上传数据。

## 第一次看什么

用支持 WebGL 2 的新版桌面浏览器直接打开 `HeartScope-v0.3.html`。如果拿到的是源码，请先按下方的开发指南构建。

1. 默认以 75 次/分暂停在第 265 ms，距 QRS 起点 105 ms。青色代表正常传导，橙色代表阻滞。先看 V1 的第二个向上波峰 R′，再沿着相同的阴影时间段看 I、V6 的宽 S 波。
2. 点击「分步回放」。从 QRS 起点以 0.1 倍速观察激动经左束支、室间隔传向右室的过程。红叉标出示例中的阻滞位置。回放依次停留在传导早期、正常 QRS 终点、V1 的 R′ 峰、阻滞 QRS 终点和复极阶段。可随时拖动波形接管播放。
3. 点「正常 85 ms」或「阻滞 140 ms」时限条，比较两侧 QRS 终点。阴影标出两者相差的 55 ms。打开「图层」观察阻滞侧主动脉瓣与肺动脉瓣开放时间的差异。
4. 「同步对照」下，旋转或缩放任一心脏会带动另一颗。要单独查看某一颗，可在顶部选择「正常传导」或「右束支阻滞」。

## 波形与操作

1. 「重点导联」显示 V1、I、V6。「单导联」可放大任一导联。同步对照时，这两种布局将正常与阻滞波形上下排列。3×4 和 12 行将两组波形叠在同一刻度上，正常用实线，阻滞用虚线。鼠标移到波形上查看读数。单击波形或横向拖动可暂停定位，双击放大，再双击返回。点击导联名称只改变选中导联。
2. 选择 12 行，默认显示 2.5 秒的同步波形。上方心率滑杆和加减按钮控制 60 到 100 次/分。下方的 0.01×、0.1×、0.25×、1× 控制观察速度。默认和分步回放使用 0.1×。在 0.01× 下，每秒只走过 10 ms，方便观察传导细节。调整心率时保留电活动与机械运动的相位，重新生成相应节律，清除旧的测量。
3. 选择单导联，从导联下拉菜单切换 I、II、III、aVR、aVL、aVF、V1–V6。开启测量后，拖动或先后点击两个位置。Δt 和 ΔV 分别表示两点之间的时长与电压差绝对值。同步对照可在同一时间段内读取两组 ΔV。跨拍测量包含途经的完整时间。时间窗可选单拍、2.5 秒、5 秒或 10 秒。蓝色虚线是可选的相对左室容积，使用独立的归一化刻度。
4. 固定方式保持图形不动，扫描方式高亮已扫过的波形，滚动方式移动波形。每一列对应同一时段，3×4 的四列可同步对照。长窗口按同一稳态心搏重复，右侧时间与底栏读数表示当前拍内时间。
5. 点击模型上的文字标注或下方的时相按钮，观察对应电活动。房室标注跳转到代表性时刻。双击三维模型复位，按住 Shift 拖动或右键拖动可平移，滚轮或双指捏合缩放。12 行模式和窄屏可从顶部打开图层。
6. 空格切换播放和暂停，左右键每次移动 10 ms。选中波形后上下键切换导联。三维画布获得焦点时方向键控制旋转。Esc 依次关闭弹层、测量、心电图展开视图。

## 本地开发

项目使用 [Bun](https://bun.com/docs/installation) 和严格模式的 TypeScript。CI 按 `package.json` 中的 `packageManager` 固定 Bun 1.5.0，开发时建议使用同一版本。依赖由 `bun.lock` 锁定。

```sh
bun install --frozen-lockfile --ignore-scripts
bun run dev
```

打开 [本地预览](http://127.0.0.1:3000/)。保存 TypeScript、CSS 或 HTML 后刷新浏览器即可查看改动。可用 `PORT=3001 bun run dev` 更换端口。修改预览脚本或包版本后请重启服务。

### 检查与构建

| 命令 | 用途 |
| --- | --- |
| `bun run format` | 用 Bun 格式化源码、样式、页面和配置 |
| `bun run format:check` | 检查格式，不改文件 |
| `bun run lint` | 用 Oxlint 检查代码，警告和显式 `any` 都会导致失败 |
| `bun run typecheck` | 分别检查浏览器代码和 Bun 脚本、测试 |
| `bun test` | 运行心动时序、心电图、三维运动及离线包测试 |
| `bun run mesh:check` | 从 OBJ 重算网格，逐字节核对 `heart.json`，保留原文件 |
| `bun run check` | 运行格式、静态分析、类型、网格及测试检查 |
| `bun run build` | 生成 `dist/HeartScope-v0.3.html` |
| `bun run ci` | 在本地依次完成全部检查和正式构建 |

`index.html` 是模板。构建会将 Three.js、应用脚本、样式、网格和许可嵌入单个 HTML。分发时只需复制 `dist/` 下对应版本的 HTML。仅当网格源文件或处理算法发生变化时才需要执行 `bun run mesh`，并随代码提交更新后的 `heart.json`。

### GitHub Actions

[CI 工作流](.github/workflows/ci.yml) 在推送及拉取请求时运行，也支持手动触发。Ubuntu 运行器按锁文件安装依赖，依次执行质量检查、测试和构建。构建成功后，可从对应运行记录的 **Artifacts** 下载 `HeartScope-<提交 SHA>`，解压即可离线打开。产物保留 14 天。工作流只读取仓库内容，不部署网站。

### 项目结构

| 路径 | 职责 |
| --- | --- |
| `src/app.ts`、`src/layers.ts`、`src/icons.ts`、`src/dom.ts` | 播放、心率、图层、界面和键盘操作 |
| `src/cycle.ts`、`src/rhythm.ts` | 心动周期、时钟变换、容积、形变与流量 |
| `src/leads.ts`、`src/signal.ts` | 模拟电压、周期缓存和波形坐标 |
| `src/comparison.ts`、`src/timeline.ts` | 双侧对照、分步回放、波形游标和测量 |
| `src/anatomy.ts`、`src/view.ts`、`src/model.ts` | 三维渲染、旋转手势、标注联动及网格类型 |
| `src/electric.ts`、`src/flow.ts` | 电传导网络、瓣叶、跨瓣流线和粒子 |
| `index.html`、`src/styles/` | 页面模板、基础样式及对照布局 |
| `scripts/page.ts`、`scripts/build.ts`、`scripts/dev.ts` | 共享打包逻辑、离线构建和开发预览 |
| `scripts/prepare.ts`、`mesh/`、`heart.json` | 网格源文件、处理脚本及量化结果 |
| `tests/` | Bun 自动化测试 |

## 模型边界

**12 导联均为教学合成信号。** I、II 和 V1–V6 由参数化模板生成。其他四路逐时刻按 III = II − I、aVR = −(I + II) / 2、aVL = I − II / 2、aVF = II − I / 2 计算。3D 动画与心电图共享时钟。尚未从心肌电源、躯干组织和电极位置求解体表电位。没有导入患者记录。P、QRS、T 定位键跳到代表性时刻，各导联波峰位置可有差别。

波形形态参考[犹他大学 ECG 教程](https://ecg.utah.edu/lesson/3)和[临床心电图概论](https://www.ncbi.nlm.nih.gov/books/NBK549803/)，导联关系参考[AHA 心电图标准化建议](https://doi.org/10.1161/CIRCULATIONAHA.106.180200)。幅度、模板参数和图层配色属于本示例的设计选择。

每拍时长为 60000 / bpm 毫秒。默认 75 次/分时为 800 ms。所有时相从统一的参考时钟映射到模拟时间。心率变化时保持本示例的 QRS 时长，调节房室传导和心室复极时序，较大的时长变化分配给舒张期。时序近似参考 [PR 与心率研究](https://pubmed.ncbi.nlm.nih.gov/2882775/)和[弗雷明汉 QT/RR 研究](https://pubmed.ncbi.nlm.nih.gov/1519533/)。这套规则用于连续教学动画，不能据此计算个人临床指标。

图形按窗口大小自适应，网格旁注明每大格的毫秒与毫伏数。长窗口会压缩显示，精细测量建议先切换到单拍和单导联。测量值来自示例函数，读数位数不表示测量精度。没有进行临床验证，不能用于诊断。

### 对照示例怎样简化了右束支阻滞

本例选择成人完全性右束支传导阻滞的一种典型表现。成人完全性阻滞的心电图特征包括 QRS 时限达到或超过 120 ms、V1 或 V2 出现末段 R′、I 和 V6 出现宽 S 波。本例还在右胸导联演示了继发性 ST-T 改变。不同个体的波形会有差异。参见 [MSD 手册专业版](https://www.msdmanuals.com/professional/cardiovascular-disorders/specific-cardiac-arrhythmias/bundle-branch-block-and-fascicular-block)。

示例把阻滞点放在右束支近端，激动沿左束支下传后经室间隔心肌到达右室。三维路径和传播速度经过简化，参见[右束支阻滞综述](https://pmc.ncbi.nlm.nih.gov/articles/PMC8142372/)。默认心率下，两组 QRS 均从第 160 ms 开始，正常侧到第 245 ms，阻滞侧到第 300 ms。示例时限分别为 85 ms 和 140 ms。

右室机械时序独立延后 30 ms，联动右室形变、三尖瓣、肺动脉瓣和相应血流，左室时序保持一致。机械延迟的方向参考[心脏磁共振研究](https://pubmed.ncbi.nlm.nih.gov/26134997/)。30 ms 是动画参数，无法从本例 55 ms 的 QRS 时限差推算。蓝色虚线仅表示相对左室容积。

### 正常传导的 75 次/分参考时序

| 周期内时间 | 房室瓣 | 半月瓣 | 观察重点 |
| --- | --- | --- | --- |
| 0 到 190 ms | 开放后逐渐关闭 | 关闭 | 心房激动、收缩与心室激动开始 |
| 190 到 240 ms | 关闭 | 关闭 | 等容收缩，心室腔容积保持不变 |
| 240 到 490 ms | 关闭 | 开放后逐渐关闭 | 心室射血，流量先增大再减小 |
| 490 到 560 ms | 关闭 | 关闭 | 等容舒张，心室腔容积保持不变 |
| 560 到 800 ms | 开放 | 关闭 | 心室充盈，延续至下一周期 |

心肌形变由分段函数和扭转场控制。瓣叶和三维流线根据解剖标志拟合，采用容积变化率和瓣口开度控制血流可见性。粒子只表达跨瓣流向，未覆盖静脉回流及冠脉灌注。关闭心肌收缩会冻结几何形态，瓣叶开合和粒子仍由时间驱动。半透明效果采用按层取最近表面再合成的方式。为方便观察，内部瓣膜、传导路径和粒子以透视方式显示，某些视角会重叠或透过前方组织可见。

时序和心电图是教学近似，容积曲线已归一化。没有进行患者特异的电生理、压力或计算流体动力学求解，不能用于诊断。

时序参考 [OpenStax 心动周期](https://openstax.org/books/anatomy-and-physiology/pages/19-3-cardiac-cycle)、CV Physiology 的[等容收缩](https://cvphysiology.com/heart-disease/hd002b)、[快速射血](https://cvphysiology.com/heart-disease/hd002c)及[心音](https://cvphysiology.com/heart-disease/hd010)介绍。

## 来源与许可

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International

[数据来源](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) · [许可说明](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

本包使用 BodyParts3D 4.0 的原始 OBJ 子集。心室壁 FJ2428 取自 IS-A，其余文件取自 PART-OF。heart.json 经过网格焊接、平滑、截取、量化等处理。主动脉按 FJ3413、FJ3411、FJ3427 的截面位置和半径重建为连续管面。着色、运动、瓣叶和传导路径另行设计。模型来源方未对本原型进行临床验证或背书。

[Three.js](https://www.npmjs.com/package/three/v/0.187.0) 使用 MIT 许可，见 THREE-LICENSE.txt 及成品内的模型来源说明。
