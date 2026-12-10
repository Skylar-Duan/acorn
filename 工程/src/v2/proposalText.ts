import type { AppData9, ProjectPatch9, ProposalChange9 } from "../core/v9/model9";

function patchText(patch: ProjectPatch9 | undefined, data: AppData9) {
  if (!patch) return "";
  const parts: string[] = [];
  if ("code" in patch) parts.push(patch.code ? `编号 ${patch.code}` : "去掉编号");
  if (patch.color) parts.push("换颜色");
  if (typeof patch.order === "number") parts.push(`排第 ${patch.order}`);
  if (patch.workspace === null) parts.push("解除文件夹与 AI 设置");
  else if (patch.workspace) {
    const ws = patch.workspace;
    if ("folder" in ws) parts.push(ws.folder ? `绑定文件夹 ${ws.folder}` : "解除文件夹");
    if ("ai" in ws) {
      const names = Array.isArray(ws.ai) ? ws.ai.map(id => data.people.find(p => p.id === id)?.name ?? id).join("、") : "";
      parts.push(ws.ai === "all" || ws.ai === null ? "开放给所有 AI" : `只开放给 ${names}`);
    }
  }
  return parts.join(" · ");
}

export function proposalText(item: ProposalChange9, data: AppData9) {
  const title = item.title ?? data.tasks.find(task => task.id === item.id)?.title ?? item.id;
  const projectName = item.title ?? data.projects.find(project => project.id === item.id)?.name ?? item.id;
  const details = patchText(item.project, data);
  switch (item.op) {
    case "complete": return `完成「${title}」`;
    case "drop": return `放弃「${title}」`;
    case "delete": return `删除「${title}」`;
    case "retitle": return `修改标题「${title}」→「${item.value}」`;
    case "create_project": return `添加项目「${item.value}」` + (details ? `（${details}）` : "");
    case "rename_project": return `项目改名「${projectName}」→「${item.value}」`;
    case "archive_project": return `归档项目「${projectName}」`;
    case "update_project": return `项目「${projectName}」：${details}`;
  }
}
