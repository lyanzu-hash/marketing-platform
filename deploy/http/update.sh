#!/usr/bin/env bash
set -euo pipefail
root=/var/www/merchant-web
repo=/var/www/merchant-source
app=本地商家素材制作/商家营销助手
project=merchant-web-18767
container=$project-app-1
mode=${1:---deploy}
fail() { echo "$*" >&2; exit 1; }
case "$mode" in --check|--deploy|--test|--init) ;; *) fail "用法: bash update.sh [--check|--test|--init|--deploy]";; esac
cd "$root/$app"
exec 9>"$root/.merchant-update.lock"
flock -n 9 || fail "已有更新正在运行"
test -s trial.env || fail '缺少 trial.env'
host=$(sed -n 's/^TRIAL_DOMAIN=//p' trial.env | tr -d '\r')
[[ $host =~ ^[a-z0-9.-]+:3007$ ]] || fail 'TRIAL_DOMAIN 应填写主机名或 IP 加 :3007'
export TRIAL_DOMAIN=$host
dc=(docker compose -p "$project" --project-directory "$PWD" --env-file "$PWD/trial.env")
compose() {
    local id=$1
    shift
    [[ $id =~ ^[0-9a-f]{40}$ ]] || return 1
    MERCHANT_RELEASE="$root/releases/$id" MERCHANT_REV="$id" \
        "${dc[@]}" -f "$root/releases/$id/deploy/http/compose.yaml" "$@"
}
inspect() { docker inspect -f "$1" "$container"; }
verify_target() {
    [[ $(inspect '{{index .Config.Labels "com.docker.compose.project"}}') == "$project" &&
       $(inspect '{{index .Config.Labels "com.docker.compose.service"}}') == app &&
       $(inspect '{{index .Config.Labels "com.docker.compose.project.working_dir"}}') == "$PWD" &&
       $(inspect '{{range .Mounts}}{{if eq .Destination "/state"}}{{.Name}}{{end}}{{end}}') == "${project}_pilot-data" &&
       $(docker port "$container" 8767/tcp) == 127.0.0.1:18767 ]]
}
health() {
    curl -fsS --max-time 10 -H "Host: $host" http://127.0.0.1:3007/healthz |
        python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("ok") is True and d.get("service")=="merchant-pilot" else 1)'
}
gitrepo() { git -C "$repo" "$@"; }
[[ $(gitrepo branch --show-current) == main && -z $(gitrepo status --porcelain) ]] || fail '源码目录必须为干净的 main 分支'
if [[ $mode == --deploy ]]; then
    verify_target && health || fail '原服务、目录、数据卷或端口不匹配'
    gitrepo pull --ff-only origin main
fi
rev=$(gitrepo rev-parse HEAD)
release=$root/releases/$rev
tmp=$(mktemp -d "$root/.stage.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
gitrepo archive "$rev" | tar -x -C "$tmp"
for f in account_sync.py account_sync.js fast_pages.py films.js lazy.js queue_sync.js video_copy.js work_manager.js screen.py workspace_page.py; do
    test -s "$tmp/web-speed/$f" || fail "缺少 $f"
done
MERCHANT_RELEASE="$tmp" MERCHANT_REV="$rev" "${dc[@]}" -f "$tmp/deploy/http/compose.yaml" config -q
python3 -m py_compile "$tmp/$app/trial_server.py" "$tmp"/web-speed/*.py
if [[ $mode == --check ]]; then
    echo "配置预检通过 $rev"
    exit 0
fi
previous=''
if [[ -f "$root/current-rev" ]]; then previous=$(cat "$root/current-rev"); fi
if [[ $mode == --deploy && $previous == "$rev" && $(inspect '{{.Config.Image}}') == "merchant-github:$rev" ]]; then
    echo "当前提交已上线 $rev"; exit 0
fi
if [[ $mode == --init ]]; then
    if docker inspect "$container" >/dev/null 2>&1 || docker volume inspect "${project}_pilot-data" >/dev/null 2>&1; then
        fail '已有容器或数据卷，不能重复初始化'
    fi
fi
# Use the same pip layer as the existing server. Only edit the disposable archive.
sed -i 's|^RUN pip install --no-cache-dir |RUN pip install -i https://pypi.tuna.tsinghua.edu.cn/simple --timeout 120 --retries 5 --no-cache-dir |' "$tmp/$app/Dockerfile.trial"
docker build -q -t "merchant-github:$rev" -f "$tmp/$app/Dockerfile.trial" "$tmp"
docker run --rm --network none --cpus 1 --memory 1500m \
    --tmpfs /run/merchant-private:uid=10987,mode=0700 \
    -v "$tmp/web-speed:/srv/merchant/web_speed:ro" --entrypoint python -i "merchant-github:$rev" - < "$tmp/deploy/http/smoke.py"
if [[ $mode == --test ]]; then exit 0; fi
if [[ ! -e $release ]]; then
    mkdir -p "$root/releases" "$tmp/package/deploy"
    cp -r "$tmp/deploy/http" "$tmp/package/deploy/"
    mkdir "$tmp/package/web-speed"
    cp "$tmp"/web-speed/*.{py,js} "$tmp/package/web-speed/"
    mv "$tmp/package" "$release"
fi
for f in "$tmp"/web-speed/*.{py,js} "$tmp"/deploy/http/*; do
    cmp -s "$f" "$release/${f#"$tmp/"}" || fail '同名发布目录与代码不一致'
done
if [[ ! -d http-private ]]; then install -d -m 750 -g 10987 http-private; fi
compose "$rev" config -q
start=(up -d --no-build --no-deps --pull never --wait --wait-timeout 180 app)
if [[ $mode == --init ]]; then
    compose "$rev" run --rm --no-deps app init-admin
else
    verify_target && health || fail '切换前目标检查失败'
    if [[ -z $previous ]]; then
        legacy=(-f compose.trial.yaml -f compose.http.yaml -f compose.update.yaml)
        "${dc[@]}" "${legacy[@]}" config -q
        [[ -s http-private/workspace.json ]] || fail '旧站点须先迁移私有清单'
    else
        [[ $(inspect '{{.Config.Image}}') == "merchant-github:$previous" ]] || fail '原版本记录不符'
        compose "$previous" config -q
    fi
fi
if compose "$rev" "${start[@]}" && verify_target && health &&
   python3 "$release/deploy/http/verify.py" "$host"; then
    printf '%s\n' "$rev" > "$tmp/rev"
    mv "$tmp/rev" "$root/current-rev"
    echo "商家助手已上线 $rev，3007 验证通过"
else
    echo '上线验证失败'
    if [[ $mode != --init ]]; then
        if [[ -n $previous ]]; then compose "$previous" "${start[@]}"
        else "${dc[@]}" "${legacy[@]}" "${start[@]}"; fi
        verify_target && health && echo '已恢复旧容器配置，数据卷未回滚'
    fi
    exit 1
fi
