# 速度与激情6（HarmonyOS 复刻版）

基于经典 J2ME 游戏《Fast & Furious 6》（Gameloft）致敬复刻的 HarmonyOS 竖屏 2D 赛车游戏。

- **bundleName**: `com.razor.sudu`
- **targetSdkVersion**: `6.0.2(22)`
- **应用图标**: 提取自原版 jar 的 `icon.png`

## 玩法

- 点击屏幕**左/右半边**变道
- **按住氮气按钮**加速（氮气条自动恢复）
- 躲避车流，超车 +50 分，里程即得分
- 撞车结束，最高分本地持久化

## 工程结构

- `entry/src/main/ets/game/GameEngine.ets` — 游戏核心（车道/车流/碰撞/氮气/计分/Canvas 渲染）
- `entry/src/main/ets/pages/Index.ets` — 主菜单 / HUD / 游戏结束界面与游戏循环
- `jar_extract/`、`extracted_assets/` — 原版 jar 解包分析产物（非工程依赖）

## 构建

用 DevEco Studio 打开工程，配置签名后运行；或命令行：

```powershell
$env:DEVECO_SDK_HOME="C:\Program Files\Huawei\DevEco Studio\sdk"
& "C:\Program Files\Huawei\DevEco Studio\tools\node\node.exe" "C:\Program Files\Huawei\DevEco Studio\tools\hvigor\bin\hvigorw.js" --mode module -p product=default assembleHap --no-daemon
```

产物：`entry/build/default/outputs/default/entry-default-unsigned.hap`

> 说明：原版 jar 主美术资源为 Gameloft 专有格式无法直接提取，游戏画面为 Canvas 自绘。
