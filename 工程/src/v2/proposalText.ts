import type { AppData9, ProposalChange9 } from "../core/v9/model9";

export function proposalText(item: ProposalChange9, data: AppData9) {
  const title = item.title ?? data.tasks.find(task => task.id === item.id)?.title ?? item.id;
  switch (item.op) {
    case "complete": return `完成「${title}」`;
    case "drop": return `放弃「${title}」`;
    case "delete": return `删除「${title}」`;
    case "retitle": return `修改标题「${title}」→「${item.value}」`;
    case "create_project": return `添加项目「${item.value}」`;
  }
}
