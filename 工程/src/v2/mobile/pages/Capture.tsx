import { capture } from "../../select";
import { useV2 } from "../../store9";
import { useMobile } from "../context";
import { Header } from "../ui/Header";
import { SwipeRow } from "../ui/SwipeRow";

export function Capture({ back }: { back(): void }) {
  const { index } = useMobile();
  const data = useV2(s => s.data);
  const tasks = capture(data, index);
  return <><Header title="随手记" back={back} /><main className="m-page">
    {tasks.length ? tasks.map(task => <SwipeRow key={task.id} task={task} />) : <small>随手记为空</small>}
  </main></>;
}
