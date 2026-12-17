# git-graph-pane

Claude Code のチャットの横に、直近 80 件のコミット履歴を表示する mod です。
デスクトップとモバイルではブランチの分岐やマージを色分けしたグラフで、ターミナルでは色付きの点で表示します。

## インストール

mod に対応した Claude Code と Git が必要です。

```sh
claude plugin marketplace add r-sawai/git-graph-pane
claude plugin install git-graph-pane@git-graph-pane --scope user
```

## 使い方

Git リポジトリでセッションを始めると、ペインが自動で開きます。
閉じたときや画面幅が狭くて表示されないときは、`/gitgraph` で開けます。

履歴は自動で更新されます。ツールバーでは左から順に次の操作ができます。

- **フェッチ** — `git fetch --all --prune` を実行します。自動フェッチは行いません。
- **再読み込み** — 履歴をすぐに更新します。
- **表示切り替え** — 全ブランチと現在のブランチのみの表示を切り替えます。

## 更新

```sh
claude plugin marketplace update git-graph-pane
claude plugin update git-graph-pane@git-graph-pane
```

## ライセンス

MIT ライセンスです。個人プロジェクトのため、サポートは行いません。
