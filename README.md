# 奶酪大盗 - 免费部署指南

这是一个基于 Node.js + Express + Socket.IO 的多人在线游戏项目。以下是推荐的免费部署平台和步骤。

## 📋 部署前准备

### 1. 确保项目可以正常运行

```bash
# 安装依赖
npm install

# 本地测试
npm start
```

访问 `http://localhost:3000` 确认游戏正常运行。

### 2. 创建 .gitignore 文件（如果还没有）

创建一个 `.gitignore` 文件，排除不需要提交的文件：

```
node_modules/
.env
*.log
.DS_Store
```

---

## 🚀 推荐部署平台

### 方案一：Render（推荐 ⭐）

**优点：**
- 完全免费（有使用限制）
- 支持 WebSocket（Socket.IO）
- 自动 HTTPS
- 从 GitHub 自动部署
- 界面友好

**步骤：**

1. **注册账户**
   - 访问 [render.com](https://render.com)
   - 使用 GitHub 账户登录

2. **准备代码仓库**
   - 将项目推送到 GitHub（如果还没有）
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git remote add origin <你的GitHub仓库地址>
   git push -u origin main
   ```

3. **创建 Web Service**
   - 在 Render 控制台点击 "New +" → "Web Service"
   - 连接你的 GitHub 仓库
   - 配置如下：
     - **Name**: `cheese-thief`（或其他名称）
     - **Environment**: `Node`
     - **Build Command**: `npm install`
     - **Start Command**: `npm start`
     - **Plan**: `Free`

4. **环境变量（可选）**
   - 如需自定义端口，可添加：
     - `PORT`: `3000`（Render 会自动设置，通常不需要）

5. **部署**
   - 点击 "Create Web Service"
   - 等待构建完成（约 2-5 分钟）
   - 部署完成后会获得一个类似 `https://cheese-thief.onrender.com` 的 URL

**注意事项：**
- 免费计划在 15 分钟无活动后会自动休眠，首次访问可能需要等待几秒启动
- 每月有使用时间限制

---

### 方案二：Railway

**优点：**
- 免费额度更宽松
- 支持 WebSocket
- 自动 HTTPS
- 使用简单

**步骤：**

1. **注册账户**
   - 访问 [railway.app](https://railway.app)
   - 使用 GitHub 登录

2. **创建项目**
   - 点击 "New Project"
   - 选择 "Deploy from GitHub repo"
   - 选择你的仓库

3. **配置**
   - Railway 会自动检测 Node.js 项目
   - 确保 `package.json` 中的 `start` 脚本正确：
     ```json
     "scripts": {
       "start": "node server.js"
     }
     ```

4. **部署**
   - Railway 会自动开始部署
   - 部署完成后会生成一个 URL
   - 在 Settings → Domains 可以设置自定义域名

**免费额度：**
- $5 免费额度/月（通常足够小型项目使用）

---

### 方案三：Fly.io

**优点：**
- 完全免费（有使用限制）
- 支持 WebSocket
- 全球 CDN
- 性能好

**步骤：**

1. **安装 Fly CLI**
   ```bash
   # Windows (PowerShell)
   powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"
   ```

2. **注册账户**
   ```bash
   fly auth signup
   ```

3. **初始化项目**
   ```bash
   fly launch
   ```
   - 选择区域（建议选择 `sin` 或 `hkg` 亚洲区域）
   - 创建应用

4. **部署**
   ```bash
   fly deploy
   ```

5. **查看 URL**
   ```bash
   fly open
   ```

---

### 方案四：Replit（最简单）

**优点：**
- 完全免费
- 无需配置，直接在浏览器中运行
- 适合演示和小型项目

**步骤：**

1. **注册账户**
   - 访问 [replit.com](https://replit.com)
   - 注册账户

2. **创建 Repl**
   - 点击 "Create Repl"
   - 选择 "Node.js" 模板
   - 名称：`cheese-thief`

3. **上传代码**
   - 将项目文件拖拽上传，或使用 Git 导入
   - 在 Replit 中打开 Shell，运行：
     ```bash
     npm install
     ```

4. **配置启动**
   - 确保 `package.json` 中有 `start` 脚本
   - 点击 "Run" 按钮

5. **分享**
   - Replit 会自动生成一个公共 URL
   - 可在 Settings → Publish 中设置自定义域名

**注意事项：**
- Replit 免费版在无活动时会暂停，但重启很快

---

## 🔧 常见问题解决

### 1. WebSocket 连接失败

确保平台支持 WebSocket：
- Render：默认支持
- Railway：默认支持
- Fly.io：默认支持
- Replit：默认支持

### 2. 端口配置

大部分平台会自动设置 `PORT` 环境变量，代码中已使用：
```javascript
const PORT = process.env.PORT || 3000;
```
无需手动配置。

### 3. CORS 问题

如果遇到跨域问题，可在 `server.js` 中添加 CORS 支持（通常不需要）：
```javascript
const cors = require('cors');
app.use(cors());
```

### 4. 静态文件路径

确保 `server.js` 中的静态文件路径正确：
```javascript
app.use(express.static(path.join(__dirname, 'Public')));
```

---

## 📝 部署检查清单

- [ ] 项目能在本地正常运行
- [ ] `package.json` 中的 `start` 脚本正确
- [ ] 代码已推送到 GitHub
- [ ] 已选择部署平台并完成配置
- [ ] 部署后测试 WebSocket 连接
- [ ] 测试多人游戏功能

---

## 🎮 部署后测试

1. 打开部署后的 URL
2. 创建一个房间，输入房间号和昵称
3. 打开多个浏览器标签页（或让朋友访问）
4. 测试多人加入房间
5. 测试游戏开始和实时通信

---

## 💡 推荐顺序

1. **新手推荐**：Render（最简单，界面友好）
2. **需要更多资源**：Railway（免费额度更大）
3. **追求性能**：Fly.io（全球 CDN）
4. **快速演示**：Replit（最快速）

---

## 📚 更多资源

- [Render 文档](https://render.com/docs)
- [Railway 文档](https://docs.railway.app)
- [Fly.io 文档](https://fly.io/docs)
- [Replit 文档](https://docs.replit.com)

---

祝部署顺利！🎉

