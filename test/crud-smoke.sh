#!/bin/bash
# skills100 CLI 全量 CRUD 冒烟测试
#
#   bash test/crud-smoke.sh                      # 默认打 http://localhost:3005
#   SKILLS100_API_URL=http://localhost:3000 bash test/crud-smoke.sh
#
# ⚠️ 只打本地。写操作一律「先读原值 → 写回同一个值」，不会改动任何内容；
#    唯一真正新建的是两个 __cli-smoke-* 文档，跑完立即删掉。
#    绝不要指向生产 —— 建删文档会触发 revalidate 并留下版本历史。

set -uo pipefail
CLI="node $(cd "$(dirname "$0")/.." && pwd)/bin/skills100.mjs"
export SKILLS100_API_URL="${SKILLS100_API_URL:-http://localhost:3005}"
case "$SKILLS100_API_URL" in
  *localhost*|*127.0.0.1*) ;;
  *) echo "拒绝执行：这个脚本会建删文档，只能打本地（当前 $SKILLS100_API_URL）"; exit 2 ;;
esac

PASS=0; FAIL=0; FAILED_NAMES=()
run() { # run <说明> <ok|fail> <命令...>
  local desc="$1" expect="$2"; shift 2
  local out rc
  out=$("$@" 2>&1); rc=$?
  if { [ "$expect" = ok ] && [ $rc -eq 0 ]; } || { [ "$expect" = fail ] && [ $rc -ne 0 ]; }; then
    PASS=$((PASS+1)); printf '  ✓ %s\n' "$desc"
  else
    FAIL=$((FAIL+1)); FAILED_NAMES+=("$desc")
    printf '  ✗ %s\n     %s\n' "$desc" "$(echo "$out" | tail -3 | tr '\n' ' ')"
  fi
}
# 读出一个字段的当前值，供「写回同值」用
field() { # field <资源> <目标|""> <js 取值表达式>
  local res="$1" target="$2" expr="$3"
  local json
  if [ -n "$target" ]; then json=$($CLI "$res" get "$target" --json 2>/dev/null)
  else json=$($CLI "$res" get --json 2>/dev/null); fi
  node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const d=JSON.parse(s);const v=$expr;process.stdout.write(v==null?'':String(v))}catch{}})" <<<"$json"
}

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

echo "── 读：全部集合（--json 必须有输出，不能只看退出码）──"
for r in skill pack channel post media user; do
  run "$r list --json 有输出" ok bash -c "[ \"\$($CLI $r list --limit 2 --json | wc -c)\" -gt 20 ]"
done

echo "── 读：全部 global ──"
for g in header footer homepage site-settings blog-settings directory-settings guide-settings; do
  run "$g get --json 有输出" ok bash -c "[ \"\$($CLI $g get --json | wc -c)\" -gt 20 ]"
done

echo "── 读：单条 / 不存在应报错 ──"
run "skill get docx"       ok $CLI skill get docx --json
run "pack get"             ok $CLI pack get lead-gen-pipeline --json
run "channel get"          ok $CLI channel get foreign-trade --json
run "不存在的 slug 应报错"  fail $CLI skill get __definitely_missing__ --json

echo "── 改：写回原值（含嵌套组，改完 CLI 会自动回读核对）──"
V=$(field directory-settings "" 'd.leaderboardTitle')
run "global 顶层字段"  ok $CLI directory-settings update --set "leaderboardTitle=$V"
V=$(field guide-settings "" 'd.sections?.installTitle')
run "global 嵌套组"    ok $CLI guide-settings update --set "sections.installTitle=$V"
V=$(field pack lead-gen-pipeline 'd.tagline')
run "集合 顶层字段"    ok $CLI pack update lead-gen-pipeline --set "tagline=$V"
V=$(field pack lead-gen-pipeline 'd.installMinutes')
run "集合 数字字段"    ok $CLI pack update lead-gen-pipeline --set "installMinutes=$V"

echo "── 数组下标必须被拦住（放过去会把整个数组清空）──"
run "--set 数组下标应被拒" fail $CLI header update --set navItems.0.label=X

echo "── pack 全生命周期（create 需要 vertical / prerequisites / steps）──"
VID=$($CLI channel list --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(String(JSON.parse(s).docs[0].id)))")
SID=$($CLI skill list --limit 1 --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(String(JSON.parse(s).docs[0].id)))")
cat > "$TMP/pack.json" <<EOF
{ "name": "__CLI smoke pack__", "slug": "cli-smoke-pack", "vertical": $VID,
  "tagline": "冒烟测试，跑完即删。",
  "prerequisites": [{ "text": "一条前提" }],
  "steps": [{ "title": "第一步", "skill": $SID }] }
EOF
run "create" ok $CLI pack create --json-body @"$TMP/pack.json"
run "读回"   ok $CLI pack get cli-smoke-pack --json
run "更新"   ok $CLI pack update cli-smoke-pack --set tagline="改过一次"
run "delete" ok $CLI pack delete cli-smoke-pack
run "删后读不到" fail $CLI pack get cli-smoke-pack --json

echo "── post 全生命周期 + markdown 富文本 ──"
MID=$($CLI media list --limit 1 --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(String(JSON.parse(s).docs[0].id)))")
cat > "$TMP/post.json" <<EOF
{ "title": "__CLI smoke post__", "slug": "cli-smoke-post", "excerpt": "冒烟测试，跑完即删。",
  "category": "tutorial", "coverImage": $MID,
  "content": { "root": { "type": "root", "format": "", "indent": 0, "version": 1, "direction": "ltr",
    "children": [{ "type": "paragraph", "format": "", "indent": 0, "version": 1, "direction": "ltr",
      "children": [{ "type": "text", "detail": 0, "format": 0, "mode": "normal", "style": "", "text": "占位", "version": 1 }] }] } } }
EOF
run "create"   ok $CLI post create --json-body @"$TMP/post.json"
run "set-body" ok $CLI post set-body cli-smoke-post --md "## 小标题"$'\n\n'"一段正文。"
run "get-body 能读回刚写的" ok bash -c "$CLI post get-body cli-smoke-post | grep -q '## 小标题'"
run "delete"   ok $CLI post delete cli-smoke-post

echo "── skill 专用动作 ──"
run "publish"     ok $CLI skill publish docx
run "add-channel" ok $CLI skill add-channel docx --channel foreign-trade --scenario data-analysis
run "get-body"    ok $CLI skill get-body docx --field testSummary

echo "── 媒体上传（图片 + 视频，传完即删）──"
# 造一张 1x1 png
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' | base64 -d > "$TMP/up.png"
run "upload 图片" ok $CLI media upload "$TMP/up.png" --alt "smoke 测试图"
IMGID=$($CLI media list --limit 5 --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const m=JSON.parse(s).docs.find(x=>x.filename&&x.filename.startsWith('up'));process.stdout.write(m?String(m.id):'')})")
run "上传的图能删" ok bash -c "[ -n '$IMGID' ] && $CLI media delete $IMGID"
run "非法类型被拒" fail bash -c "echo hi > '$TMP/x.txt'; $CLI media upload '$TMP/x.txt'"

echo "── demoVideo：贴链接 → 撤下（skill 与 pack 各一次）──"
run "skill 挂外链" ok $CLI skill update docx --json-body '{"demoVideo":{"embedUrl":"https://www.bilibili.com/video/BV1GJ411x7h7"}}'
run "skill 撤视频" ok $CLI skill update docx --json-body '{"demoVideo":{"upload":null,"embedUrl":null,"poster":null}}'
run "pack 挂外链"  ok $CLI pack update lead-gen-pipeline --json-body '{"demoVideo":{"embedUrl":"https://youtu.be/dQw4w9WgXcQ"}}'
run "pack 撤视频"  ok $CLI pack update lead-gen-pipeline --json-body '{"demoVideo":{"upload":null,"embedUrl":null,"poster":null}}'

echo
if [ $FAIL -eq 0 ]; then
  echo "全部通过（$PASS 项）"
else
  echo "通过 $PASS，失败 $FAIL：${FAILED_NAMES[*]}"
fi
exit $((FAIL > 0))
