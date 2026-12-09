# 命运石之门：非决定论的恋爱函数

在 SillyTavern 或 TauriTavern 播放角色卡的视觉小说格式输出。线上脚本通过 HTTPS 素材站加载场景、立绘、动画、字体和音频。如果媒体不可用，仍可播放文字和旁白。

## 角色脚本 · 舞台模式

1. 到酒馆助手的「脚本库」，在当前角色卡的「角色脚本」范围内新增脚本，命名「非决定论的恋爱函数 · 游戏模式」。
2. 复制 [fullscreen-loader.txt](tavern/fullscreen-loader.txt) 的完整内容，启用脚本并允许此角色卡运行角色脚本。
3. 关闭此卡的楼层播放器显示正则。舞台脚本会直接读取该角色卡里最新一条可播放的 AI 回复。

如果你的角色脚本还在使用带 `@v0.x.x` 的地址，复制上面的脚本内容替换一次。以后新版发布并部署到 GitHub Pages 后，刷新酒馆即可更新。楼层模式的老用户也只需用新版 [replace.txt](tavern/replace.txt) 更新一次正则的替换内容。

如果连 GitHub Pages 的固定入口也偶尔请求失败，可以用新版安装片段替换一次角色脚本。就连固定入口加载不成功时，它也能在酒馆里提示并提供重试。 [安装片段](tavern/fullscreen-loader.txt)

脚本加载后会隐藏酒馆的聊天楼层和输入框，在酒馆中间显示「开启非决定论的恋爱函数世界线」。点击封面进入标题页。「继续游戏」在当前聊天从最新可播放的 AI 楼层开头进入。尚无可播放楼层时，「开始游戏」会打开输入框等待首条剧情。「读取游戏」列出当前聊天所有可播放的 AI 楼层，选中并确认后，酒馆会创建并打开一个以所选楼层为结尾的聊天分支。「鉴赏」可查看场景图和试听曲目，曲名与楼层指令使用的名称一致。

每段演出结束时，可以点选 `选项|内容` 提供的行动，也可以用游戏内的输入框自由发送。选项右上角可切换「点击发送」和「添加到输入框」。点击封面下的「隐藏入口」或游戏里的「返回聊天」可恢复酒馆原有的聊天和输入框。离开卡片或停用角色脚本时还原原界面。舞台继续使用已有的楼层文本和 MVU 规范。 [酒馆助手脚本库](https://n0vi028.github.io/JS-Slash-Runner-Doc/guide/基本用法/脚本库.html)

请把[楼层演出操作手册](docs/楼层演出操作手册.md)和附带的场景、立绘、音乐列表提供给生成回复的模型。

从标题页或剧情的「系统」菜单打开「阅读模式」，可查看当前聊天的剧情正文。每页显示一个楼层，可以前后翻页，也可以按实际楼层号直接跳转。关闭后会回到打开阅读模式前的界面。

舞台和阅读模式都读取每条回复中最后一个已闭合的 `<VNPlay>…</VNPlay>` 块。演出格式的场景、音乐、台词和选项都写在这对标签内。

发送失败，或酒馆未返回可播放的回复时，舞台会显示「回复失败」。选「重新尝试」会移除这次失败的 AI 回复并重新生成，已发送的玩家楼层会继续使用。选「回到发送前」会移除这次失败的回复和玩家楼层，并把原文填回游戏输入框。

剧情中打开「电话」，选择角色即可查看当前聊天最新已写入楼层的 `stat_data.角色`。如果新楼层还在生成变量，手机会暂时显示上一份有效状态。MVU 写入后，打开的手机页会刷新。

## 酒馆正则 · 楼层模式

1. 安装兼容当前酒馆版本的酒馆助手，并开启其「渲染器」。为当前角色卡创建一条作用域正则，命名「非决定论的恋爱函数 · 楼层播放器」。
2. 查找内容复制 [find.txt](tavern/find.txt)，替换内容复制 [replace.txt](tavern/replace.txt)。三反引号在替换内容内。
3. 作用范围只勾「AI 输出」，勾选「仅影响显示 / Alter Chat Display」，取消「仅影响后端提示词 / Alter Outgoing Prompt」。启用「在编辑时运行 / Run On Edit」，宏替换选「不替换」，深度和修剪项留空。允许本卡的局部正则运行。
4. 用完整的 `<VNPlay>…</VNPlay>` 包住演出行。MVU 更新块放在演出之后。

可用来测试的一条 AI 回复

```text
<VNPlay>
场景|设备室
音乐|研究所日常
旁白|实验桌旁还亮着一盏灯。
牧濑红莉栖|服装=白大褂|姿势=C|表情=害羞|先把刚才的记录核对一下。
</VNPlay>
```

播放器通过酒馆助手读取本楼层当前候选的原始消息。正则只替换显示，原始台词和 `<UpdateVariable>` 块仍留在酒馆记录中。MVU 启用并完成初始化后，界面显示该楼层的日期、时间、路线、地点与资金。 [酒馆正则文档](https://docs.sillytavern.app/extensions/regex/) · [酒馆助手渲染器](https://n0vi028.github.io/JS-Slash-Runner-Doc/guide/基本用法/渲染器.html)

## 发布更新

GitHub Pages 从 `main` 根目录发布固定入口。发布时先推送新版标签，用 `git rev-parse <标签>` 取得完整提交哈希，再确认 jsDelivr 能通过标签和提交哈希读取入口。把 `loader.js` 中的 `release` 和 `revision` 一起更新后推送到 `main`。玩家重试时会用同一提交的哈希地址重新加载模块。回退时也要同时改回旧标签及对应的提交哈希。Pages 部署和浏览器缓存更新可能需要几分钟。 [固定入口](loader.js)

## 发布媒体

在 Windows 上启动下节描述的本机资源服务。用 [媒体导出工具](tools/export-hosted-media.py) 导出当前清单引用的场景、音频、角色和现有动画图集。给每次媒体发布使用一个新的版本目录，例如 `r2`。

```powershell
python -B tools/export-hosted-media.py 'I:/signal-visual-novel/assets' 'I:/signal-vn-work/online-media-r2' --version r2
```

`inventory.json` 列出各分片。将 `core` 的 `.nojekyll` 和 `r2/` 发布到 `signal-visual-novel-media` 的项目 Pages，其余分片发布到对应后缀的项目 Pages，例如 `signal-visual-novel-media-characters`。若新旧版本累计超过单站点容量，用 `--prefix` 指定一组新站点以保留回退能力。确认线上媒体索引、资源清单、动画清单和图集都能读取，再更新 [`hostedTavernMediaBase`](game/asset-url.mjs) 并走上面的脚本发布流程。

线上播放器使用已生成的动作图集。素材站缺少某个表情和动作组合时，播放器会尝试其他画质或显示静态立绘。现场生成新组合使用本地预览。

舞台模式首次打开标题页时，可以选择下载开场素材包或继续在线游玩。从标题页或剧情的「系统 → 素材管理」可以查看进度、暂停、补下载和清除本地素材。下载的素材保存在当前酒馆网址所在的浏览器中，会优先用于开场。缺少的素材照常从线上读取。

更新公开媒体版本或修改默认开场的演出指令后，重新生成播放器使用的开场包清单。使用同一个媒体导出目录执行下列命令。

```powershell
node tools/export-opening-media-pack.mjs 'I:/signal-vn-work/online-media-r2'
```

## 本机媒体

先启动包含本机授权资源的现有游戏预览，再在本仓库目录运行

```powershell
node tools/local-media.mjs
```

默认媒体接口为 `http://127.0.0.1:47842/`，上游为 `http://127.0.0.1:47841`。默认支持 Windows TauriTavern 的 `http://tauri.localhost`，以及浏览器酒馆在 `127.0.0.1` 或 `localhost` 上的 HTTP 端口 `8000` 和 `8009`。可用 `VN_MEDIA_UPSTREAM` 和 `VN_MEDIA_PORT` 指定本机资源源和桥接端口。自定义酒馆来源时，用 `VN_MEDIA_ORIGINS` 提供以逗号分隔的完整来源列表。原版素材与本机生成的图集留在游戏资源端。

全宽舞台的封面从本机媒体桥读取。将封面 PNG 放在该仓库本地的 `.local/launcher-art.png`。图片放在 Git 忽略的目录。未配置图片时，入口仍可显示标题并打开游戏。

标题页的[实验室底图](assets/title-worldline.webp)是使用 ImageGen 制作的原创插画。六位角色的立绘从本机媒体桥加载并叠放在两侧。[英文字标](assets/title-wordmark-en.png)和[中文副标题](assets/title-subtitle-zh.png)为独立透明 PNG。

词表中的新增背景和音乐由本机媒体桥从 `.local/scenes/` 和 `.local/music/` 加载。更新媒体桥代码后，用当前版本重新启动 `node tools/local-media.mjs`。媒体桥只在 `/floor-media.json` 列出本机已有的对应文件，前端按演出需要请求图片或音乐。

本机媒体桥按表情和动作生成并缓存图集。静态紧近景保留 `4096 × 2560` 的无损图，播放动作时采用 `2048 × 1280` 的紧近景图集或 `1536 × 1536` 的通用图集。新版动作以每秒 30 帧采样，新生成的动作图集使用更紧密的排版。媒体桥优先使用完整的新版图集，也能读取已有的 30 帧缓存。浏览器为每个正在播放的 30 帧动作保留下一页的预取空间。缺页时短暂保持当前帧，动作结束后回到高清静态图。

Windows 上用 x64 C# 编译器构建 [`tools/RenderPortraitDetail.cs`](tools/RenderPortraitDetail.cs)，引用已安装的 `FreeMote.dll`、`FreeMote.NET.dll`、`System.Drawing.dll` 和 `System.Windows.Forms.dll`。在 `.local/portrait-detail-config.json` 中填写绝对路径，`catalog` 指向已导入的角色目录 JSON，`helpers` 指向已有原版模型的导出脚本目录，`models` 指向已准备的角色模型目录，`library` 指向 FreeMote 库，`renderer` 指向编译后的程序，`python` 指向安装了 Pillow 的 Python。`.local/portrait-detail/` 保存输出的图集。安装新版渲染器并重启媒体桥后，`/portrait-performance?detail=close` 的 `motion: true` 表示已启用 30 帧动作图集。

运行 `node tools/verify-portrait-coverage.mjs` 检查本机模型、表情、动作和三档景别。给命令传入媒体桥地址和世界书 JSON 路径，可以同时核对 AI 能调用的角色。

## 立绘构图编辑器

启动本机媒体桥后，打开 [立绘构图编辑器](http://127.0.0.1:47842/tools/portrait-editor/)。在研究所休息区对照远景、中景和近景里的角色，可以切换服装和姿势。点角色卡上的「放大」，可在大图里调整并保存。比例和上移量作用于当前角色在该景别的所有服装和姿势。数值以游戏默认构图为基准，上移量为负数时表示下移。

点击「保存配置」后，编辑器会写入本机的 `.local/portrait-framing.json`。刷新酒馆即可应用。可以在每张卡片上恢复该角色在当前景别的默认构图，然后保存。

如果旧版媒体桥仍占用 `47842`，可以设置 `$env:VN_MEDIA_PORT = '47843'` 启动新版，再打开 [并行端口的编辑器](http://127.0.0.1:47843/tools/portrait-editor/)。使用默认媒体地址的舞台会检测这个新版端口。

## E-mote 实时立绘

全宽舞台可以从本机媒体桥载入 E-mote WebGL。把 SDK 导出的 `emotedriver.js`、`emoteplayer.js` 和它们用到的文件放在 `.local/emote/driver/`。用 E-mote 编辑器按 `WEBGL` 格式导出角色模型，把 `.emtbytes` 放在 `.local/emote/models/`。这两个目录都由本机读取。完成后启动新版媒体桥，刷新酒馆。 [M2 的 WebGL 导出步骤](https://emote.mtwo.co.jp/2018/04/01/ティラノスクリプトでのsdk差し替え/)

在 `.local/emote/manifest.json` 里登记每套服装。例如下面的时间轴与变量名需要换成实际模型中的名称。

```json
{
  "models": [{
    "character": "kurisu",
    "variant": "c-lab-coat",
    "file": "kurisu-lab-coat.emtbytes",
    "idle": "Idle",
    "expressions": { "smile": "Smile" },
    "actions": { "nod": "Nod" },
    "mouth": { "name": "Mouth", "values": [0, 20, 40, 60, 80, 100] },
    "blink": { "names": ["EyeL", "EyeR"], "open": 100, "closed": 0 }
  }]
}
```

`character`、`variant` 及映射的键填项目角色目录里的 ID。`idle` 填主时间轴，表情和动作填可叠加的差分时间轴。`mouth` 和 `blink` 是可选的变量映射，省略时由模型自身处理。可以为每套服装增加 `scale`、`x`、`y`，在 1536 × 1536 画布中校准立绘的尺寸和中心偏移，使它与现有镜头构图对齐。缺少映射、读取失败、WebGL 上下文丢失或启用减少动效时，舞台会用现有立绘资源显示。

运行 `node --test` 检查楼层桥接与媒体接口。直接通过静态 HTTP 服务打开 [index.html](index.html) 可运行独立文字试玩。
