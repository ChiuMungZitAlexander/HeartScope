# HeartScope v0.4.1

用两颗可旋转的三维心脏，比较正常传导与三种传导阻滞。两侧均为窦性心律，共用心率、时间轴和视角。电传导、12 导联心电图、心肌形变、瓣叶和跨瓣血流随时间一起变化。可离线使用，无需上传数据。

## 先试一次传导实验

用支持 WebGL 2 的新版桌面浏览器打开 `HeartScope-v0.4.1.html`。如果拿到的是源码，请先按下方的开发指南构建。

1. 默认暂停在 75 次/分的第 265 ms。青色为正常，橙色为阻滞。观察 V1 的第二个向上波峰 R′，再沿着阴影对照 I 和 V6 的宽 S 波。此时正常侧 QRS 已结束，右束支阻滞侧的右室仍在激动。
2. 用顶部橙色菜单切换到「左束支阻滞」。先看红叉换到了哪条束支，再点「分步回放」。激动从右室经室间隔传向左室。点击「宽 R 波」可以定格观察 I 和 V6 的切迹。
3. 切到「一度房室阻滞」，看 II 导联。正常侧和阻滞侧的 P 波同时出现。将橙色滑杆向右拖，观察阻滞侧的 QRS 和心室收缩怎样后移。选 2.5 秒时间窗，查看连续几拍是否每个 P 波后都有 QRS。
4. 点击正常与阻滞两条时限条，分别跳到阴影左右边界。打开「图层」检查四个瓣膜的状态。点击三维模型上的窦房结或房室结标注，可跳到该侧激动经过的代表性时刻。

| 教学示例 | 橙色滑杆 | 默认值 | 重点导联 | 阴影表示 |
| --- | --- | --- | --- | --- |
| 完全性右束支传导阻滞（RBBB） | QRS 120–160 ms | 140 ms | V1、I、V6 | 两个 QRS 终点之间的时间 |
| 完全性左束支传导阻滞（LBBB） | QRS 120–160 ms | 150 ms | V1、I、V6 | 两个 QRS 终点之间的时间 |
| 一度房室传导阻滞（AVB） | PR 210–250 ms | 240 ms | II、I、V1 | 两个 QRS 起点之间的时间 |

点击右上角的「操作说明与模型来源」，展开「查看当前传导时序」。表格按本拍窦房结放电后的毫秒数列出各段起止时间。以 75 次/分、一度房室阻滞的默认参数为例，正常侧房室结在第 78–126 ms 停留，阻滞侧在第 78–206 ms 停留。两侧希氏束的传播都用时 34 ms，因此 QRS 起点分别是第 160 和 240 ms。

每档相差 5 ms。滑杆旁的复位键只恢复当前示例。每个示例在本次打开页面期间保留自己的时长。手动调参时，暂停的游标保持在原时刻，方便观察同一时刻的变化。切换示例会暂停并定位到重点波形。顶部「同步对照」「正常」「阻滞」可切换双心和单心视图。双心视图下，旋转或缩放任一心脏会带动另一颗。

## 波形与操作

1. 「重点导联」随示例切换。「单导联」可放大任一导联。同步对照时，这两种布局将正常与阻滞波形上下排列。3×4 和 12 行将两组波形叠在同一刻度上，正常用实线，阻滞用虚线。鼠标移到波形上查看读数。单击波形或横向拖动可暂停定位，双击放大，再双击返回。点击导联名称只改变选中导联。
2. 选择 12 行，默认显示 2.5 秒的同步波形。上方心率滑杆和加减按钮控制 60 到 100 次/分。下方的 0.01×、0.1×、0.25×、1× 控制观察速度。默认和分步回放使用 0.1×。在 0.01× 下，每秒只走过 10 ms，方便观察传导细节。调整心率时按当前观察侧的电活动重新定位。更改心率、示例或传导时长会清除旧的测量。
3. 选择单导联，从导联下拉菜单切换 I、II、III、aVR、aVL、aVF、V1–V6。开启测量后，拖动或先后点击两个位置。Δt 和 ΔV 分别表示两点之间的时长与电压差绝对值。同步对照可在同一时间段内读取两组 ΔV。跨拍测量包含途经的完整时间。时间窗可选单拍、2.5 秒、5 秒或 10 秒。蓝色虚线是可选的相对左室容积，使用独立的归一化刻度。双行模式分别画出两侧的容积。波形叠加时只画正常侧的容积。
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
| `bun run build` | 生成 `dist/HeartScope-v0.4.1.html` |
| `bun run ci` | 在本地依次完成全部检查和正式构建 |

`index.html` 是模板。构建会将 Three.js、应用脚本、样式、网格和许可嵌入单个 HTML。分发时只需复制 `dist/` 下对应版本的 HTML。仅当网格源文件或处理算法发生变化时才需要执行 `bun run mesh`，并随代码提交更新后的 `heart.json`。

### GitHub Actions

[CI 工作流](.github/workflows/ci.yml) 在推送及拉取请求时运行，也支持手动触发。Ubuntu 运行器按锁文件安装依赖，依次执行质量检查、测试和构建。构建成功后，可从对应运行记录的 **Artifacts** 下载 `HeartScope-<提交 SHA>`，解压即可离线打开。产物保留 14 天。工作流只读取仓库内容，不部署网站。

### 项目结构

| 路径 | 职责 |
| --- | --- |
| `src/app.ts`、`src/layers.ts`、`src/icons.ts`、`src/dom.ts` | 播放、心率、图层、界面和键盘操作 |
| `src/cycle.ts`、`src/rhythm.ts` | 心动周期、时钟变换、容积、形变与流量 |
| `src/network.ts` | 单拍传导网络、节点停留与路径传播、P 波终点及 QRS 起止时刻 |
| `src/conduction.ts` | 将示例滑杆换算为网络参数，把计算结果映射到心电图和分侧机械时序 |
| `src/leads.ts`、`src/signal.ts` | 模拟电压、周期缓存和波形坐标 |
| `src/comparison.ts`、`src/lesson.ts`、`src/timeline.ts` | 双侧对照、分步回放、波形游标和测量 |
| `src/anatomy.ts`、`src/view.ts`、`src/model.ts` | 三维渲染、旋转手势、标注联动及网格类型 |
| `src/electric.ts`、`src/flow.ts` | 电传导网络、瓣叶、跨瓣流线和粒子 |
| `index.html`、`src/styles/` | 页面模板、基础样式及对照布局 |
| `scripts/page.ts`、`scripts/build.ts`、`scripts/dev.ts` | 共享打包逻辑、离线构建和开发预览 |
| `scripts/prepare.ts`、`mesh/`、`heart.json` | 网格源文件、处理脚本及量化结果 |
| `tests/` | Bun 自动化测试 |

### 在代码中调整传导参数

`activate(bpm, parameters)` 从本拍 0 ms 的窦房结放电开始，按上游激动抵达的先后计算每段起止时间。八个中继节点各有独立的停留时间，十三条路径各有独立的起始延迟和相对速度。两条束支并行计算，一条被阻断时，对侧仍可沿室间隔心肌传向阻滞侧。

| 参数 | 含义 |
| --- | --- |
| `nodeDelayMs` | 为指定节点设置停留时长，单位为 ms。正常房室结的默认值随心率变化，其他中继节点默认不停留。显式设置会覆盖该节点的默认值。 |
| `paths[id].delayMs` | 节点释放后，这条路径单独等待的时间，默认为 0 ms。 |
| `paths[id].speed` | 相对速度，默认为 1。传播耗时等于该路径的参考耗时除以倍率。起始延迟不随倍率缩放。 |
| `block` | 省略时左右束支都通。可设为 `rightBundle` 或 `leftBundle`，停止对应束支的前向快传导。 |

`activation.nodes` 记录抵达和释放时刻，`activation.paths` 记录传播起止时刻。未启用或无法到达的路径和节点返回 `null`。QRS 从希氏束远端释放时开始，到最后一条参与传导的心室末梢或游离壁路径结束时为止。三维纤维和心肌高亮随各自区域的传导时间变化。心电图仍使用合成模板，按 P 波终点、QRS 起止等关键时刻调整时间轴。

例如，在项目根目录用 Bun 运行下面的 TypeScript，可以把一度房室阻滞的 PR 设定与左束支阻滞的 QRS 设定放在同一拍里。

```ts
import { presetParameters, simulateConduction } from './src/conduction.ts'
import { rhythm } from './src/rhythm.ts'

const clock = simulateConduction(rhythm(75), {
  ...presetParameters('avb', 240),
  ...presetParameters('lbbb', 150),
})
const { qrsStart, qrsEnd, paths } = clock.activation
console.log(qrsStart, qrsEnd, qrsEnd - qrsStart) // 240 390 150
console.log(paths.leftBundle) // null
```

也可直接传入 `{ nodeDelayMs: { av: 60 }, paths: { rightBundle: { speed: 0.8, delayMs: 5 } } }`。速度必须为有限正数，延迟必须为有限非负数。单拍模型要求 P 波在 QRS 开始前结束，QRS 后要为 T 波和下一拍留出时间。超出时序边界的组合会抛出 `RangeError`。页面仍提供三种预设和对应滑杆，组合配置目前通过代码使用。

## 模型边界

**12 导联均为教学合成信号。** I、II 和 V1–V6 由参数化模板生成。其他四路逐时刻按 III = II − I、aVR = −(I + II) / 2、aVL = I − II / 2、aVF = II − I / 2 计算。3D 动画与心电图共享时钟。尚未从心肌电源、躯干组织和电极位置求解体表电位。没有导入患者记录。P、QRS、T 定位键跳到代表性时刻，各导联波峰位置可有差别。

波形形态参考[犹他大学 ECG 教程](https://ecg.utah.edu/lesson/3)和[临床心电图概论](https://www.ncbi.nlm.nih.gov/books/NBK549803/)，导联关系参考[AHA 心电图标准化建议](https://doi.org/10.1161/CIRCULATIONAHA.106.180200)。幅度、模板参数和图层配色属于本示例的设计选择。

每拍时长为 60000 / bpm 毫秒。默认 75 次/分时为 800 ms。两侧共用拍内的物理时间，分别将它映射到激动、波形和机械运动的参考时刻。心率变化时保持选定的 QRS 时长，正常侧调节房室传导和心室复极时序，较大的时长变化分配给舒张期。时序近似参考 [PR 与心率研究](https://pubmed.ncbi.nlm.nih.gov/2882775/)和[弗雷明汉 QT/RR 研究](https://pubmed.ncbi.nlm.nih.gov/1519533/)。这套规则用于连续教学动画，不能据此计算个人临床指标。

图形按窗口大小自适应，网格旁注明每大格的毫秒与毫伏数。长窗口会压缩显示，精细测量建议先切换到单拍和单导联。测量值来自示例函数，读数位数不表示测量精度。没有进行临床验证，不能用于诊断。

### 传导参数怎样影响模拟

两种束支阻滞都在保留正常快传导路径时序的基础上，改变阻滞位置、跨室间隔传播方向和相应的波形模板。调节 QRS 时限会改变正常 QRS 结束后剩余激动的传播时长，随后逐渐回到共同的 T 波峰时刻。正常 QRS 为 85 ms。滑杆表示教学模型中的时限，不能换算为病情严重程度、组织传导速度或阻滞百分比。

#### 右束支阻滞

本例选择成人完全性右束支传导阻滞的一种典型表现。成人完全性阻滞的心电图特征包括 QRS 时限达到或超过 120 ms、V1 或 V2 出现末段 R′、I 和 V6 出现宽 S 波。本例还在右胸导联演示了继发性 ST-T 改变。不同个体的波形会有差异。参见 [MSD 手册专业版](https://www.msdmanuals.com/professional/cardiovascular-disorders/specific-cardiac-arrhythmias/bundle-branch-block-and-fascicular-block)。

示例把阻滞点放在右束支近端，激动沿左束支下传后经室间隔心肌到达右室。三维路径和传播速度经过简化，参见[右束支阻滞综述](https://pmc.ncbi.nlm.nih.gov/articles/PMC8142372/)。默认心率下，两组 QRS 均从第 160 ms 开始，正常侧到第 245 ms，阻滞侧到第 300 ms。示例时限分别为 85 ms 和 140 ms。

右室机械时序独立延后 30 ms，联动右室形变、三尖瓣、肺动脉瓣和相应血流，左室时序保持一致。机械延迟的方向参考[心脏磁共振研究](https://pubmed.ncbi.nlm.nih.gov/26134997/)。30 ms 是动画参数，无法从本例 55 ms 的 QRS 时限差推算。蓝色虚线仅表示相对左室容积。

#### 左束支阻滞

示例关闭左束支的前向快传导，激动先沿右束支下传，再从右向左跨室间隔传至左室游离壁。默认心率和参数下，QRS 从第 160 ms 延续到第 310 ms。V1 呈向下的 QS 波，I、V5、V6 呈宽而有切迹的 R 波，伴有与主波方向相反的 ST-T 改变。左室形变、二尖瓣、主动脉瓣和相应血流延迟 30 ms，右室保持基准时序。30 ms 同样是独立的动画假设。传播方向与波形参考[左束支阻滞的电激动和机械活动综述](https://pmc.ncbi.nlm.nih.gov/articles/PMC3294208/)及[左束支阻滞心电图综述](https://pmc.ncbi.nlm.nih.gov/articles/PMC6931474/)。

#### 一度房室阻滞

PR 间期从 P 波起点量到 QRS 起点。成人一度房室传导阻滞的 PR 间期超过 200 ms，每个 P 波后都有 QRS。参见 [MSD 手册专业版](https://www.msdmanuals.com/professional/cardiovascular-disorders/specific-cardiac-arrhythmias/atrioventricular-block)。

本例把额外延迟放在房室结。心房激动和收缩仍与正常侧同步，左右束支均能下传，两个心室一起推迟激动，QRS 形态和 85 ms 时限保持不变。默认 75 次/分时，PR 从 160 ms 延长至 240 ms。调节心率时，正常 PR 随心率变化，阻滞侧保留滑杆设定的 PR。为保持同一个 RR 间期，模型在 T 波峰后压缩剩余时相。此处没有模拟二度和三度房室阻滞、漏搏或逸搏。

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
