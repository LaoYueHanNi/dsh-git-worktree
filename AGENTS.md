具有长期决策价值的非平凡变更须在同一个提交里新增或更新 docs/decisions/ 下的决策记录（纯机械/局部及小 UI 调整豁免），规范见 docs/decisions/README.md

无用户明确指令，禁止更新 package.json 的版本号（version 字段）；发版升号由用户发起，且应作独立的 chore 提交，并同步在根目录 CHANGELOG.md 中补充对应版本的更新说明（供 publish.yml 自动同步为 GitHub Release）。
