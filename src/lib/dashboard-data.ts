import type { Appointment, Notification, Profile, Role } from "@/types";
import { professionalBookingBlockReason } from "@/lib/professional-dashboard-store";
import { getOptionalSupabase, getSupabase, safeFileName } from "@/lib/supabase";

const supabase = () => getOptionalSupabase() ?? getSupabase();

export const dashboardData = {
  profile: {
    async get(userId: string) {
      const { data, error } = await supabase()
        .from("profiles")
        .select("id, role, email, full_name, phone, sms_notifications, email_notifications")
        .eq("id", userId)
        .single();
      if (error) throw error;
      let professional = null;
      let verification = null;
      if (data.role === "professional") {
        const [directory, proof] = await Promise.all([
          supabase()
            .from("professional_directory")
            .select("full_name, specialty, clinic_address, clinic_phone, fee_dt, is_verified")
            .eq("user_id", userId)
            .maybeSingle(),
          supabase()
            .from("professional_verifications")
            .select("license_id, document_path, status")
            .eq("user_id", userId)
            .maybeSingle(),
        ]);
        if (directory.error) throw directory.error;
        if (proof.error) throw proof.error;
        professional = directory.data;
        verification = proof.data;
      }
      return { ...data, professional, verification };
    },

    async submitVerification(userId: string, licenseId: string, file: File) {
      if (!licenseId.trim())
        throw new Error("Saisissez votre numéro d'inscription à l'Ordre ou votre patente.");
      const path = `${userId}/${Date.now()}-${safeFileName(file.name)}`;
      const { error: uploadError } = await supabase()
        .storage.from("professional-verification")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const { error } = await supabase().from("professional_verifications").upsert(
        {
          user_id: userId,
          license_id: licenseId.trim(),
          document_path: path,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
      if (error) {
        await supabase().storage.from("professional-verification").remove([path]);
        throw error;
      }
    },
  },

  async professionals() {
    const { data, error } = await supabase()
      .from("professional_directory")
      .select("user_id, full_name, specialty, clinic_address, clinic_phone, fee_dt, is_verified")
      .order("full_name");
    if (error) throw error;
    return data ?? [];
  },

  async appointments(userId: string, role: Role) {
    const column = role === "client" ? "client_id" : "professional_id";
    const { data, error } = await supabase()
      .from("appointments")
      .select(
        "id, client_id, professional_id, client_name, client_phone, client_email, professional_name, appointment_date, start_time, service_name, status, created_at",
      )
      .eq(column, userId)
      .order("appointment_date", { ascending: false })
      .order("start_time", { ascending: true });
    if (error) throw error;
    return (data ?? []).map(
      (item) =>
        ({
          id: Number(item.id),
          client_id: item.client_id,
          professional_id: item.professional_id,
          client_name: item.client_name,
          client_phone: item.client_phone,
          client_email: item.client_email,
          professional_name: item.professional_name,
          date: item.appointment_date,
          start_time: item.start_time.slice(0, 5),
          end_time: "",
          service_name: item.service_name,
          service_id: null,
          status: item.status as Appointment["status"],
        }) satisfies Appointment,
    );
  },

  async createAppointment(
    clientId: string,
    professional: { user_id: string; full_name: string },
    values: {
      client_name: string;
      client_phone: string;
      client_email: string;
      date: string;
      start_time: string;
    },
  ) {
    if (!values.client_name.trim() || !/^\d{8}$/.test(values.client_phone.replace(/\D/g, "")))
      throw new Error(
        "Complétez votre nom et votre numéro de téléphone dans Mon Profil avant de réserver.",
      );
    const unavailableReason = professionalBookingBlockReason(
      professional.user_id,
      values.date,
      values.start_time,
    );
    if (unavailableReason) throw new Error(unavailableReason);

    const { data, error } = await supabase()
      .from("appointments")
      .insert({
        client_id: clientId,
        professional_id: professional.user_id,
        client_name: values.client_name.trim(),
        client_phone: values.client_phone.replace(/\D/g, ""),
        client_email: values.client_email.trim(),
        professional_name: professional.full_name,
        appointment_date: values.date,
        start_time: values.start_time,
        service_name: "Consultation",
        status: "pending",
      })
      .select("id")
      .single();
    if (error) throw error;
    return data;
  },

  async updateAppointmentStatus(id: number, status: "confirmed" | "cancelled", userId: string) {
    const { error } = await supabase()
      .from("appointments")
      .update({ status })
      .eq("id", id)
      .eq("professional_id", userId)
      .eq("status", "pending");
    if (error) throw error;
  },

  async cancelAppointment(id: number, userId: string) {
    const { error } = await supabase()
      .from("appointments")
      .update({ status: "cancelled" })
      .eq("id", id)
      .eq("client_id", userId)
      .in("status", ["pending", "confirmed"]);
    if (error) throw error;
  },

  notifications: {
    async list(userId: string) {
      const { data, error } = await supabase()
        .from("notifications")
        .select("id, type, text, created_at, is_read")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []).map(
        (item) =>
          ({
            id: Number(item.id),
            type: item.type,
            text: item.text,
            created_at: item.created_at,
            read: item.is_read,
          }) satisfies Notification,
      );
    },
    async markRead(userId: string, id: number) {
      const { error } = await supabase()
        .from("notifications")
        .update({ is_read: true })
        .eq("id", id)
        .eq("user_id", userId);
      if (error) throw error;
    },
    async clear(userId: string) {
      const { error } = await supabase().from("notifications").delete().eq("user_id", userId);
      if (error) throw error;
    },
  },

  subscribe(
    userId: string,
    role: Role,
    onChange: (table: "appointments" | "notifications") => void,
  ) {
    try {
      const client = getOptionalSupabase();
      if (!client) return () => {};
      const appointmentColumn = role === "client" ? "client_id" : "specialist_id";
      const channel = client
        .channel(`dashboard:${userId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "appointments",
            filter: `${appointmentColumn}=eq.${userId}`,
          },
          () => onChange("appointments"),
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
          () => onChange("notifications"),
        )
        .subscribe();
      return () => {
        void client.removeChannel(channel);
      };
    } catch {
      return () => {};
    }
  },

  async profileById(userId: string): Promise<Pick<Profile, "name" | "phone">> {
    const { data, error } = await supabase()
      .from("profiles")
      .select("full_name, phone")
      .eq("id", userId)
      .single();
    if (error) throw error;
    return { name: data.full_name, phone: data.phone };
  },
};
