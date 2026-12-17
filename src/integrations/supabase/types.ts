export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          arrival_at: string
          arrival_jetty_id: string | null
          berthing_code: string | null
          berthing_month: number | null
          berthing_sequence: number | null
          bg_name: string
          bg_norm: string | null
          buyer_id: string
          created_at: string
          created_by: string | null
          current_jetty_id: string | null
          data_status: string
          id: string
          nomination_number: string
          reference_code: string
          status: string
          tb_name: string | null
          tb_norm: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          arrival_at: string
          arrival_jetty_id?: string | null
          berthing_code?: string | null
          berthing_month?: number | null
          berthing_sequence?: number | null
          bg_name: string
          bg_norm?: never
          buyer_id: string
          created_at?: string
          created_by?: string | null
          current_jetty_id?: string | null
          data_status?: string
          id?: string
          nomination_number: string
          reference_code: string
          status?: string
          tb_name?: string | null
          tb_norm?: never
          updated_at?: string
        }
        Update: {
          arrival_at?: string
          arrival_jetty_id?: string | null
          berthing_code?: string | null
          berthing_month?: number | null
          berthing_sequence?: number | null
          bg_name?: string
          bg_norm?: never
          buyer_id?: string
          created_at?: string
          created_by?: string | null
          current_jetty_id?: string | null
          data_status?: string
          id?: string
          nomination_number?: string
          reference_code?: string
          status?: string
          tb_name?: string | null
          tb_norm?: never
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_arrival_jetty_id_fkey"
            columns: ["arrival_jetty_id"]
            isOneToOne: false
            referencedRelation: "jetties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "buyers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_current_jetty_id_fkey"
            columns: ["current_jetty_id"]
            isOneToOne: false
            referencedRelation: "jetties"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_cargo_data: {
        Row: {
          activity_id: string
          cob_raw: string
          created_at: string
          created_by: string | null
          id: string
          is_current: boolean
          message_id: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          cob_raw: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_current?: boolean
          message_id?: string | null
          version: number
        }
        Update: {
          activity_id?: string
          cob_raw?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_current?: boolean
          message_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "activity_cargo_data_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_cargo_data_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_draft_surveys: {
        Row: {
          activity_id: string
          aft_raw: string | null
          created_at: string
          created_by: string | null
          fwd_raw: string | null
          id: string
          is_current: boolean
          md_raw: string | null
          message_id: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          aft_raw?: string | null
          created_at?: string
          created_by?: string | null
          fwd_raw?: string | null
          id?: string
          is_current?: boolean
          md_raw?: string | null
          message_id?: string | null
          version: number
        }
        Update: {
          activity_id?: string
          aft_raw?: string | null
          created_at?: string
          created_by?: string | null
          fwd_raw?: string | null
          id?: string
          is_current?: boolean
          md_raw?: string | null
          message_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "activity_draft_surveys_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_draft_surveys_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_events: {
        Row: {
          activity_id: string
          created_at: string
          created_by: string | null
          event_type: string
          id: string
          message_id: string | null
          occurred_at: string
          source: string
          source_text: string | null
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          created_at?: string
          created_by?: string | null
          event_type: string
          id?: string
          message_id?: string | null
          occurred_at: string
          source?: string
          source_text?: string | null
        }
        Update: {
          activity_id?: string
          created_at?: string
          created_by?: string | null
          event_type?: string
          id?: string
          message_id?: string | null
          occurred_at?: string
          source?: string
          source_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_events_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_events_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_jetty_history: {
        Row: {
          activity_id: string
          created_at: string
          created_by: string | null
          id: string
          jetty_id: string
          message_id: string | null
          moved_at: string
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          jetty_id: string
          message_id?: string | null
          moved_at: string
        }
        Update: {
          activity_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          jetty_id?: string
          message_id?: string | null
          moved_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_jetty_history_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_jetty_history_jetty_id_fkey"
            columns: ["jetty_id"]
            isOneToOne: false
            referencedRelation: "jetties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_jetty_history_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_message_links: {
        Row: {
          activity_id: string
          created_at: string
          id: string
          message_id: string
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          created_at?: string
          id?: string
          message_id: string
        }
        Update: {
          activity_id?: string
          created_at?: string
          id?: string
          message_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_message_links_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_message_links_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_remarks: {
        Row: {
          activity_id: string
          created_at: string
          created_by: string | null
          id: string
          line_norm: string | null
          line_order: number
          line_text: string
          message_id: string | null
          occurred_at: string | null
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          line_norm?: never
          line_order?: number
          line_text: string
          message_id?: string | null
          occurred_at?: string | null
        }
        Update: {
          activity_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          line_norm?: never
          line_order?: number
          line_text?: string
          message_id?: string | null
          occurred_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_remarks_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_remarks_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_temperatures: {
        Row: {
          activity_id: string
          created_at: string
          id: string
          label: string
          label_norm: string | null
          message_id: string | null
          value_raw: string
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          created_at?: string
          id?: string
          label: string
          label_norm?: never
          message_id?: string | null
          value_raw: string
        }
        Update: {
          activity_id?: string
          created_at?: string
          id?: string
          label?: string
          label_norm?: never
          message_id?: string | null
          value_raw?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_temperatures_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_temperatures_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_extractions: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          message_id: string
          model: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          message_id: string
          model: string
          payload: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          message_id?: string
          model?: string
          payload?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "ai_extractions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          id: string
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          id?: string
          key: string
          updated_at?: string
          value: NonNullable<Json>
        }
        Update: {
          id?: string
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          new_data: Json | null
          old_data: Json | null
          row_id: string | null
          table_name: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          new_data?: Json | null
          old_data?: Json | null
          row_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          new_data?: Json | null
          old_data?: Json | null
          row_id?: string | null
          table_name?: string
        }
        Relationships: []
      }
      buyers: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: []
      }
      incoming_messages: {
        Row: {
          channel: string
          content_hash: string
          id: string
          processed_at: string | null
          processing_error: string | null
          processing_status: string
          raw_text: string
          received_at: string
          source_type: string
          submitted_by: string | null
          whatsapp_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          channel?: string
          content_hash: string
          id?: string
          processed_at?: string | null
          processing_error?: string | null
          processing_status?: string
          raw_text: string
          received_at?: string
          source_type: string
          submitted_by?: string | null
          whatsapp_message_id?: string | null
        }
        Update: {
          channel?: string
          content_hash?: string
          id?: string
          processed_at?: string | null
          processing_error?: string | null
          processing_status?: string
          raw_text?: string
          received_at?: string
          source_type?: string
          submitted_by?: string | null
          whatsapp_message_id?: string | null
        }
        Relationships: []
      }
      jetties: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          number: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          number: number
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          number?: number
        }
        Relationships: []
      }
      nomination_sequences: {
        Row: {
          buyer_id: string
          last_number: number
          month: number
          year: number
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          last_number?: number
          month: number
          year: number
        }
        Update: {
          buyer_id?: string
          last_number?: number
          month?: number
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "nomination_sequences_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "buyers"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_barge_data: {
        Row: {
          applied_activity_id: string | null
          bg_norm: string | null
          created_at: string
          id: string
          message_id: string
          status: string
          tb_norm: string | null
        }
        ComputedFields: never
        Insert: {
          applied_activity_id?: string | null
          bg_norm?: string | null
          created_at?: string
          id?: string
          message_id: string
          status?: string
          tb_norm?: string | null
        }
        Update: {
          applied_activity_id?: string | null
          bg_norm?: string | null
          created_at?: string
          id?: string
          message_id?: string
          status?: string
          tb_norm?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pending_barge_data_applied_activity_id_fkey"
            columns: ["applied_activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pending_barge_data_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      planned_arrival_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          eta_at: string | null
          id: string
          message_id: string | null
          planned_arrival_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          eta_at?: string | null
          id?: string
          message_id?: string | null
          planned_arrival_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          eta_at?: string | null
          id?: string
          message_id?: string | null
          planned_arrival_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "planned_arrival_history_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planned_arrival_history_planned_arrival_id_fkey"
            columns: ["planned_arrival_id"]
            isOneToOne: false
            referencedRelation: "planned_arrivals"
            referencedColumns: ["id"]
          },
        ]
      }
      planned_arrivals: {
        Row: {
          barge_length: string | null
          bg_name: string
          bg_norm: string | null
          buyer_id: string | null
          buyer_text: string | null
          created_at: string
          eta_at: string | null
          id: string
          jetty_id: string | null
          matched_activity_id: string | null
          message_id: string | null
          status: string
          tb_name: string | null
          tb_norm: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          barge_length?: string | null
          bg_name: string
          bg_norm?: never
          buyer_id?: string | null
          buyer_text?: string | null
          created_at?: string
          eta_at?: string | null
          id?: string
          jetty_id?: string | null
          matched_activity_id?: string | null
          message_id?: string | null
          status?: string
          tb_name?: string | null
          tb_norm?: never
          updated_at?: string
        }
        Update: {
          barge_length?: string | null
          bg_name?: string
          bg_norm?: never
          buyer_id?: string | null
          buyer_text?: string | null
          created_at?: string
          eta_at?: string | null
          id?: string
          jetty_id?: string | null
          matched_activity_id?: string | null
          message_id?: string | null
          status?: string
          tb_name?: string | null
          tb_norm?: never
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "planned_arrivals_buyer_id_fkey"
            columns: ["buyer_id"]
            isOneToOne: false
            referencedRelation: "buyers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planned_arrivals_jetty_id_fkey"
            columns: ["jetty_id"]
            isOneToOne: false
            referencedRelation: "jetties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planned_arrivals_matched_activity_id_fkey"
            columns: ["matched_activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planned_arrivals_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          full_name: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string
          full_name?: string
          id: string
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          id?: string
        }
        Relationships: []
      }
      review_tasks: {
        Row: {
          activity_id: string | null
          candidate_activity_ids: string[]
          created_at: string
          id: string
          message_id: string
          reasons: NonNullable<Json>
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          activity_id?: string | null
          candidate_activity_ids?: string[]
          created_at?: string
          id?: string
          message_id: string
          reasons?: NonNullable<Json>
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          activity_id?: string | null
          candidate_activity_ids?: string[]
          created_at?: string
          id?: string
          message_id?: string
          reasons?: NonNullable<Json>
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_tasks_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_tasks_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "incoming_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_edit_activity: { Args: { _activity_id: string }; Returns: boolean }
      create_activity: {
        Args: {
          p_arrival_at: string
          p_berthing_code: string
          p_bg_name: string
          p_buyer_id: string
          p_jetty_id: string
          p_message_id: string
          p_source: string
          p_source_text: string
          p_tb_name: string
        }
        Returns: string
      }
      fill_activity_gaps: {
        Args: {
          p_activity_id: string
          p_berthing_code: string
          p_tb_name: string
        }
        Returns: undefined
      }
      has_any_role: { Args: { _user_id: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_first_admin_candidate: {
        Args: { _confirmed_at: string; _email: string }
        Returns: boolean
      }
      is_operator: { Args: { _user_id: string }; Returns: boolean }
      is_reviewer: { Args: { _user_id: string }; Returns: boolean }
      norm_name: { Args: { x: string }; Returns: string }
      record_jetty_move: {
        Args: {
          p_activity_id: string
          p_jetty_id: string
          p_message_id: string
          p_moved_at: string
        }
        Returns: boolean
      }
      save_cargo: {
        Args: { p_activity_id: string; p_cob_raw: string; p_message_id: string }
        Returns: undefined
      }
      save_draft_survey: {
        Args: {
          p_activity_id: string
          p_aft: string
          p_fwd: string
          p_md: string
          p_message_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "coordinator" | "activity_creator" | "staff"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "coordinator", "activity_creator", "staff"],
    },
  },
} as const
