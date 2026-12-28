import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import type { TicketCategory, TicketPriority } from "@peopleos/shared-types";
import { api, errorMessage } from "@/lib/session";
import { Button, Card, Choice, ErrorBox, Field, Screen } from "@/ui/kit";

const CATEGORIES: { value: TicketCategory; label: string }[] = [
  { value: "HR_QUERY", label: "HR question" },
  { value: "PAYROLL", label: "Payroll" },
  { value: "LEAVE_ATTENDANCE", label: "Leave or attendance" },
  { value: "IT_SUPPORT", label: "IT support" },
  { value: "ASSET", label: "Asset" },
  { value: "FACILITIES", label: "Facilities" },
  { value: "OTHER", label: "Other" },
];
const PRIORITIES: { value: TicketPriority; label: string }[] = [
  { value: "LOW", label: "Low" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HIGH", label: "High" },
  { value: "URGENT", label: "Urgent" },
];

export default function NewTicketScreen() {
  const qc = useQueryClient();
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<TicketCategory>("HR_QUERY");
  const [priority, setPriority] = useState<TicketPriority>("MEDIUM");
  const [error, setError] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => {
      if (!subject.trim()) throw new Error("Write a short subject.");
      if (!description.trim()) throw new Error("Tell us what you need.");
      return api.helpdesk.create({ subject: subject.trim(), description: description.trim(), category, priority });
    },
    onSuccess: (t) => {
      void qc.invalidateQueries({ queryKey: ["helpdesk"] });
      router.replace({ pathname: "/helpdesk/[id]", params: { id: t.id } });
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Screen keyboard>
      <Card style={{ gap: 16 }}>
        <Field label="Subject" value={subject} onChangeText={setSubject} maxLength={120} />
        <Choice label="About" value={category} options={CATEGORIES} onChange={setCategory} />
        <Choice label="How urgent" value={priority} options={PRIORITIES} onChange={setPriority} />
        <Field label="Details" value={description} onChangeText={setDescription} multiline numberOfLines={5} style={{ minHeight: 120, textAlignVertical: "top" }} />
        {error ? <ErrorBox message={error} /> : null}
        <Button title="Send ticket" loading={send.isPending} onPress={() => { setError(null); send.mutate(); }} />
      </Card>
    </Screen>
  );
}
