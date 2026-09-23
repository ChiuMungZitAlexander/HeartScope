# HeartScope 正常心动周期

直接使用下载的 `HeartScope-实时心脏.html` 即可离线体验。推荐使用桌面端支持 WebGL 2、ES 模块和 import map 的浏览器。打开时默认按 0.1 倍速播放，每 8 秒演示一次心跳。若系统启用了减少动态效果，页面默认暂停。

## 快速观察

- 点击「等容收缩」定格在 213 ms，观察金色光沿束支向心尖和心室壁传播。按左、右单步按钮以 10 ms 为间隔查看。
- 切到「心室射血」，关闭心肌壁、四个心腔和大血管，从不同方向观察瓣膜与血流。再点击「心室充盈」，比较开放的瓣膜和流向。
- 直接在下方的 Ⅱ 导联曲线上拖动进行定位。点击「心室容积」叠加相对容积曲线。播放倍率不改变心律。
- 鼠标拖动旋转，按住 Shift 或右键拖动平移，滚轮缩放。双击模型复位。触屏可双指捏合和移动。

## 本地构建

已有 Node.js 24 和 npm 的环境中，在解压目录执行以下命令。项目唯一运行依赖锁定为 Three.js 0.187.0，依赖版本通过 npm 官方 latest 标签核对。

```sh
npm ci --ignore-scripts
npm test
npm run build
```

构建产物为本目录下的 `HeartScope-实时心脏.html`。不需要本地服务器。构建脚本将 Three.js、项目模块、处理后的网格和许可内容嵌入文档。运行时不下载模型，也不上传任何数据。

| 文件 | 职责 |
| --- | --- |
| index.html / app.mjs | 界面、播放时钟、图层状态与事件 |
| cycle.mjs | 800 ms 时序、相对心室容积、合成 Ⅱ 导联和三维坐标形变 |
| anatomy.mjs | Three.js 离屏渲染、表面着色及分层透视合成 |
| electric.mjs | 窦房结、房室结、束支与末梢的传导路径及脉冲动画 |
| flow.mjs | 四个瓣膜的瓣叶形变、流线和跨瓣粒子 |
| view.mjs / timeline.mjs | 视角、手势、标注、心电图和时相定位 |
| heart.json | 已处理的网格，可直接打包 |
| prepare.mjs | 从原始 OBJ 焊接、平滑、裁切、重建、量化并输出网格 |
| test.mjs | 时序、瓣膜、粒子、心腔几何容积与循环连续性检查 |

如需重新处理模型，源码包中附有本次选取的 OBJ 文件。执行 `node prepare.mjs mesh` 后再运行测试和构建即可。原始坐标经旋转后，5.97 个绘图单位为 1 mm。网格按每单位 24 级量化，用于 GPU 的坐标以四腔视角中心为原点并翻转 Y 轴。修改形变规则时，请一并更新 cycle.mjs 和 anatomy.mjs 中的顶点着色器，以保持流线、标注、传导束和各个表面对齐。

## 生理假设

此原型只演示正常窦性心律，75 次/分。时间从窦房结激动开始计。界面将连续的电活动与机械活动按观察重点分段，两者有时间重叠。左右心同类瓣膜的开闭时刻做了同步简化。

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
