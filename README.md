# 回声调度室 · 酒馆前端

在 SillyTavern 或 TauriTavern 的角色消息楼层播放视觉小说格式输出。发布仓库提供前端代码，原版媒体由用户现有的本地资源服务加载。如果媒体不可用，仍可播放文字和旁白。

## 酒馆正则

1. 安装兼容当前酒馆版本的酒馆助手，并开启其「渲染器」。为当前角色卡创建一条作用域正则，命名「回声调度室 · 楼层播放器」。
2. 查找内容复制 [find.txt](tavern/find.txt)，替换内容复制 [replace.txt](tavern/replace.txt)。三反引号在替换内容内。
3. 作用范围只勾「AI 输出」，启用「更改聊天显示 / Alter Chat Display」，取消「更改发出的提示词 / Alter Outgoing Prompt」。启用「编辑时运行 / Run On Edit」，宏替换选「不替换」，深度和修剪项留空。允许本卡的作用域正则运行。
4. 模型回复从 `场景|`、`音乐|`、`旁白|` 或支持的`角色名|` 开始。也支持用 `<VNPlay>…</VNPlay>` 包住演出行。MVU 更新块放在演出之后。

可用来测试的一条 AI 回复

```text
场景|设备室
音乐|bgm03
旁白|实验桌旁还亮着一盏灯。
牧濑红莉栖|服装=白大褂|姿势=C|表情=害羞|先把刚才的记录核对一下。
```

播放器通过酒馆助手读取本楼层当前候选的原始消息。正则只替换显示，原始台词和 `<UpdateVariable>` 块仍留在酒馆记录中。MVU 启用并完成初始化后，界面显示该楼层的日期、时间、路线、地点与资金。 [酒馆正则文档](https://docs.sillytavern.app/extensions/regex/) · [酒馆助手渲染器](https://n0vi028.github.io/JS-Slash-Runner-Doc/guide/基本用法/渲染器.html)

## 本机媒体

先启动包含本机授权资源的现有游戏预览，再在本仓库目录运行

```powershell
node tools/local-media.mjs
```

默认媒体接口为 `http://127.0.0.1:47842/`，上游为 `http://127.0.0.1:47841`。可用 `VN_MEDIA_UPSTREAM`、`VN_MEDIA_PORT` 和 `VN_MEDIA_ORIGINS` 指定本机资源源、端口和酒馆来源。默认支持 Windows TauriTavern 的 `http://tauri.localhost`，以及 `http://127.0.0.1:8000`、`http://localhost:8000`。删除替换内容中的 `data-vn-media-base` 可直接使用纯文字版。原版素材与本机生成的图集留在游戏资源端。

运行 `node --test` 检查楼层桥接与媒体接口。直接通过静态 HTTP 服务打开 [index.html](index.html) 可运行独立文字试玩。
