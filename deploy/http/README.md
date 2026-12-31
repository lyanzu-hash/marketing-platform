# 商家营销助手 HTTP 部署

本方案针对 Ubuntu、Docker Compose v2、Nginx 和 3007 端口。原 HTTPS 部署继续使用仓库的 deploy.sh。HTTP 没有传输加密，限可信网络使用。不要通过 HTTP 传送生产密码或敏感素材。

## 已有服务器日常更新

```bash
sudo bash /var/www/merchant-web/update.sh
```

脚本仅更新 merchant-web-18767 项目的 app 服务。先核对工作目录、卷和端口，再快进拉取 main，从同一提交构建镜像并将 web-speed 以只读方式挂载到 /srv/merchant/web_speed。隔离测试完成后才切换。切换失败时尝试恢复原容器，数据库不会回滚。原有 trial.env、模型和数据卷不随 Git 更新。

- --check 检查服务器源码目录的当前提交，不拉取或启动容器。
- --test 从当前提交构建并用临时账号进行隔离测试，不连接生产卷。
- 当前提交号保存在 /var/www/merchant-web/current-rev，挂载目录为 releases/提交号/web-speed。修改旧的散落文件不会更新现行版本。
- 更新脚本本身如有变化，审核后用下面的 install 命令单独替换。不要将旧的 compose.update.yaml 或原站点 deploy.sh 与新版混用。

## 新服务器首次部署

先安装 Git、Python 3、Docker、Compose、Nginx、curl 和 flock，并配置 GitHub 仓库的只读访问。仅对空目录执行以下步骤。

```bash
cd /var/www
git clone -b main git@github.com:lyanzu-hash/marketing-platform.git merchant-source
app=本地商家素材制作/商家营销助手
mkdir -p "merchant-web/$app"
install -m 755 merchant-source/deploy/http/update.sh merchant-web/update.sh
install -m 600 "merchant-source/$app/trial.env.sample" "merchant-web/$app/trial.env"
```

在 trial.env 中设置 TRIAL_DOMAIN 为主机或 IP 加 :3007，不带协议。按需填写 AI 配置。将 merchant-3007.conf.example 复制为 /etc/nginx/conf.d/merchant-3007.conf，修改 server_name。需要嵌入大屏时将可信大屏父页面的来源加入根路径 frame-ancestors。先确认端口未占用，再运行 nginx -t && systemctl reload nginx。只对外提供 3007，应用端口绑定 127.0.0.1:18767。

```bash
bash /var/www/merchant-web/update.sh --check
bash /var/www/merchant-web/update.sh --init
```

按终端提示创建管理员。首次部署默认显示登录页。若已经创建卷但初始化中断，保留卷，检查账号初始化和 Nginx 状态后用同一版本的 Compose 配置恢复，禁止删除卷重试。

## 私有数据与迁移

工作目录为 /var/www/merchant-web/本地商家素材制作/商家营销助手。备份工作目录中的 trial.env、http-private、backups、模型和完整的 merchant-web-18767_pilot-data 数据卷。数据卷中的 live/account-sync 保存工作区与媒体，live/account-films 保存历史原片，live/accounts.sqlite3 保存账号库。Git 只保存程序。迁移数据时应在停止本应用写入的条件下制作一致备份。

http-private/workspace.json 由运行用户 10987 只读访问。默认无需创建。显式设置 shared_id 会允许匿名访客查看并修改指定工作区，勿用于私人账号。新站点需要共享时应使用专门的商家账号。旧站点的 migrate.py 仅用于原五条历史作品的迁移，须先确认原共享账号与原片归属一致。以旧容器挂载的 trial_server_http.py 和不存在的输出文件路径作为参数，它只提取清单，不执行旧代码。清单文件建议 root:10987、0640，目录为 root:10987、0750。禁止提交清单或账号数据。

## 手动恢复旧版本

保留上一个镜像、发布目录和 current-rev 记录。以下命令从工作目录运行，将 OLD 设为之前已验证的完整提交号，确认原卷存在后执行。

```bash
export MERCHANT_REV="${OLD:?请设置旧提交号}"
export MERCHANT_RELEASE="/var/www/merchant-web/releases/$MERCHANT_REV"
docker compose -p merchant-web-18767 --project-directory "$PWD" --env-file trial.env \
  -f "$MERCHANT_RELEASE/deploy/http/compose.yaml" up -d --no-build --no-deps --pull never --wait app
```

验证 3007 健康检查和作品页后同步更新 current-rev。首次迁移前的版本使用原工作目录下的 compose.trial.yaml、compose.http.yaml 和 compose.update.yaml，按该顺序用三个 -f 选项替换上面单个 -f，恢复旧脚本并移走 current-rev。
