import type { WhoopConnection, WhoopCycle } from '../../supabase/functions/_shared/whoop';
import type { EmailReviewCase, EmailReviewEvent, EmailReviewIntake } from '../../supabase/functions/_shared/emailReview';
import type { RefinementProgressRow } from '../lib/refinementProgress';

type WhoopConnectionRow = WhoopConnection & {
  user_id:string; generation:string; granted_scopes:string[]; revoked_at:string | null;
  lease_token:string | null; lease_until:string | null; updated_at:string;
};
type WhoopCycleRow = { user_id:string; cycle_id:number; cycle_start:string; summary:WhoopCycle; synced_at:string };
type PrivateTable<Row, RequiredKeys extends keyof Row> = { Row:Row; Insert:Pick<Row,RequiredKeys> & Partial<Row>; Update:Partial<Row> };

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      // Meeting archive decisions use item_kind=meeting, item_id=review, complete/not_started only.
      refinement_item_progress: PrivateTable<RefinementProgressRow & { created_at: string }, 'user_id' | 'note_id' | 'source_id' | 'item_kind' | 'item_id'>;
      email_review_cases: PrivateTable<EmailReviewCase, 'user_id' | 'message_id' | 'request_key' | 'source_version'>;
      email_review_intakes: PrivateTable<EmailReviewIntake, 'user_id' | 'run_key' | 'covered_from' | 'covered_through' | 'complete'>;
      email_review_events: PrivateTable<EmailReviewEvent, 'user_id' | 'case_id' | 'kind' | 'after'>;
      whoop_connections: PrivateTable<WhoopConnectionRow,'user_id'>;
      whoop_credentials: PrivateTable<{user_id:string;encrypted_tokens:string;updated_at:string},'user_id'|'encrypted_tokens'>;
      whoop_oauth_states: PrivateTable<{state_hash:string;user_id:string;generation:string;connection_ids:string[];expires_at:string},'state_hash'|'user_id'|'generation'|'expires_at'>;
      whoop_cycle_summaries: PrivateTable<WhoopCycleRow,keyof WhoopCycleRow>;
      whoop_agent_access: PrivateTable<{user_id:string;agent_connection_id:string;granted_at:string},'user_id'|'agent_connection_id'>;
      whoop_audit_events: PrivateTable<{id:string;user_id:string;kind:string;created_at:string},'user_id'|'kind'>;
      notebooks: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      sections: {
        Row: {
          id: string;
          notebook_id: string;
          user_id: string;
          name: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          notebook_id: string;
          user_id: string;
          name?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          notebook_id?: string;
          user_id?: string;
          name?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      notes: {
        Row: {
          id: string;
          user_id: string;
          section_id: string | null;
          title: string;
          content: string;
          content_blocks: Json | null;
          linked_event_id: string | null;
          linked_occurrence_start_at: string | null;
          triaged_at: string | null;
          scratch_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          section_id?: string | null;
          title?: string;
          content?: string;
          content_blocks?: Json | null;
          linked_event_id?: string | null;
          linked_occurrence_start_at?: string | null;
          triaged_at?: string | null;
          scratch_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          section_id?: string | null;
          title?: string;
          content?: string;
          content_blocks?: Json | null;
          linked_event_id?: string | null;
          linked_occurrence_start_at?: string | null;
          triaged_at?: string | null;
          scratch_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      workstreams: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          description: string;
          status: 'active' | 'paused' | 'closed';
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          description?: string;
          status?: 'active' | 'paused' | 'closed';
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          description?: string;
          status?: 'active' | 'paused' | 'closed';
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      note_workstreams: {
        Row: {
          user_id: string;
          workstream_id: string;
          note_id: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          workstream_id: string;
          note_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          workstream_id?: string;
          note_id?: string;
          created_at?: string;
        };
      };
      profiles: {
        Row: {
          user_id: string;
          first_name: string | null;
          timezone: string | null;
          outlook_ics_url: string | null;
          outlook_ics_last_synced_at: string | null;
          priority_escalation: Json | null;
          enabled_addons: string[];
          notify_email_enabled: boolean;
          notify_email_digest_enabled: boolean;
          /** Stored as a Postgres `time` value, e.g. `'07:30:00'`. */
          notify_email_digest_local_time: string;
          notify_email_escalation_enabled: boolean;
          notify_email_reminder_enabled: boolean;
          notify_email_last_digest_at: string | null;
          /** Override recipient — when null, the user's auth email is used. */
          notify_email_address: string | null;
          notify_in_app_nudges_enabled: boolean;
          notify_browser_nudges_enabled: boolean;
          meeting_rules: Json;
          /** Custom weekly routine template; null uses the built-in guide. */
          weekly_routine: Json | null;
          focus_queue: Json | null;
          memory_last_synced_at: string | null;
          /** Standing instructions the agent reads at the start of every run. */
          agent_playbook: string | null;
          agent_last_run_at: string | null;
          /** Last time the owner opened the agent activity log. */
          agent_log_seen_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          first_name?: string | null;
          timezone?: string | null;
          outlook_ics_url?: string | null;
          outlook_ics_last_synced_at?: string | null;
          priority_escalation?: Json | null;
          enabled_addons?: string[];
          notify_email_enabled?: boolean;
          notify_email_digest_enabled?: boolean;
          notify_email_digest_local_time?: string;
          notify_email_escalation_enabled?: boolean;
          notify_email_reminder_enabled?: boolean;
          notify_email_last_digest_at?: string | null;
          notify_email_address?: string | null;
          notify_in_app_nudges_enabled?: boolean;
          notify_browser_nudges_enabled?: boolean;
          meeting_rules?: Json;
          weekly_routine?: Json | null;
          focus_queue?: Json | null;
          memory_last_synced_at?: string | null;
          agent_playbook?: string | null;
          agent_last_run_at?: string | null;
          agent_log_seen_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          first_name?: string | null;
          timezone?: string | null;
          outlook_ics_url?: string | null;
          outlook_ics_last_synced_at?: string | null;
          priority_escalation?: Json | null;
          enabled_addons?: string[];
          notify_email_enabled?: boolean;
          notify_email_digest_enabled?: boolean;
          notify_email_digest_local_time?: string;
          notify_email_escalation_enabled?: boolean;
          notify_email_reminder_enabled?: boolean;
          notify_email_last_digest_at?: string | null;
          notify_email_address?: string | null;
          notify_in_app_nudges_enabled?: boolean;
          notify_browser_nudges_enabled?: boolean;
          meeting_rules?: Json;
          weekly_routine?: Json | null;
          focus_queue?: Json | null;
          memory_last_synced_at?: string | null;
          agent_playbook?: string | null;
          agent_last_run_at?: string | null;
          agent_log_seen_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      tasks: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          done: boolean;
          deleted_at: string | null;
          restored_at: string | null;
          priority: string;
          priority_set_at: string;
          due_date: string | null;
          review_date: string | null;
          due_time: string | null;
          reminder_sent_at: string | null;
          linked_event_id: string | null;
          description: string;
          waiting_on: string | null;
          chase_snoozed_until: string | null;
          last_chased_at: string | null;
          estimated_minutes: number | null;
          tags: string[];
          reschedule_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          done?: boolean;
          deleted_at?: string | null;
          restored_at?: string | null;
          priority?: string;
          priority_set_at?: string;
          due_date?: string | null;
          review_date?: string | null;
          due_time?: string | null;
          reminder_sent_at?: string | null;
          linked_event_id?: string | null;
          description?: string;
          waiting_on?: string | null;
          chase_snoozed_until?: string | null;
          last_chased_at?: string | null;
          estimated_minutes?: number | null;
          tags?: string[];
          reschedule_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          done?: boolean;
          deleted_at?: string | null;
          restored_at?: string | null;
          priority?: string;
          priority_set_at?: string;
          due_date?: string | null;
          review_date?: string | null;
          due_time?: string | null;
          reminder_sent_at?: string | null;
          linked_event_id?: string | null;
          description?: string;
          waiting_on?: string | null;
          chase_snoozed_until?: string | null;
          last_chased_at?: string | null;
          estimated_minutes?: number | null;
          tags?: string[];
          reschedule_count?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      time_entries: {
        Row: {
          id: string;
          user_id: string;
          label: string;
          started_at: string;
          ended_at: string | null;
          task_id: string | null;
          project_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          label?: string;
          started_at: string;
          ended_at?: string | null;
          task_id?: string | null;
          project_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          label?: string;
          started_at?: string;
          ended_at?: string | null;
          task_id?: string | null;
          project_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      time_projects: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          created_at?: string;
          updated_at?: string;
        };
      };
      events: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          start_at: string;
          duration_minutes: number;
          timezone: string;
          recurrence: string;
          interval: number;
          by_weekday: number[] | null;
          until_at: string | null;
          count: number | null;
          source: string;
          outlook_source_key: string | null;
          outlook_cancelled_at: string | null;
          prep_required: boolean;
          allow_back_to_back: boolean;
          debrief_required: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          start_at: string;
          duration_minutes?: number;
          timezone: string;
          recurrence?: string;
          interval?: number;
          by_weekday?: number[] | null;
          until_at?: string | null;
          count?: number | null;
          source?: string;
          outlook_source_key?: string | null;
          outlook_cancelled_at?: string | null;
          prep_required?: boolean;
          allow_back_to_back?: boolean;
          debrief_required?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          start_at?: string;
          duration_minutes?: number;
          timezone?: string;
          recurrence?: string;
          interval?: number;
          by_weekday?: number[] | null;
          until_at?: string | null;
          count?: number | null;
          source?: string;
          outlook_source_key?: string | null;
          outlook_cancelled_at?: string | null;
          prep_required?: boolean;
          allow_back_to_back?: boolean;
          debrief_required?: boolean;
          created_at?: string;
          updated_at?: string;
        };
      };
      meeting_debrief_states: {
        Row: {
          id: string;
          user_id: string;
          event_id: string;
          occurrence_start_at: string;
          status: string;
          snoozed_until: string | null;
          snooze_mode: string | null;
          notes: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          event_id: string;
          occurrence_start_at: string;
          status?: string;
          snoozed_until?: string | null;
          snooze_mode?: string | null;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          event_id?: string;
          occurrence_start_at?: string;
          status?: string;
          snoozed_until?: string | null;
          snooze_mode?: string | null;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
      };
      memory_chunks: {
        Row: {
          id: string;
          user_id: string;
          source_type: string;
          source_id: string;
          chunk_index: number;
          content: string;
          embedding: string | null;
          metadata: Json;
          source_updated_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          source_type: string;
          source_id: string;
          chunk_index?: number;
          content: string;
          embedding?: string | null;
          metadata?: Json;
          source_updated_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          source_type?: string;
          source_id?: string;
          chunk_index?: number;
          content?: string;
          embedding?: string | null;
          metadata?: Json;
          source_updated_at?: string | null;
          created_at?: string;
        };
      };
      routine_item_states: {
        Row: {
          id: string;
          user_id: string;
          template_version: string;
          routine_date: string;
          item_id: string;
          status: string;
          completed_at: string | null;
          notes: string;
          task_id: string | null;
          event_id: string | null;
          metadata: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          template_version: string;
          routine_date: string;
          item_id: string;
          status?: string;
          completed_at?: string | null;
          notes?: string;
          task_id?: string | null;
          event_id?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          template_version?: string;
          routine_date?: string;
          item_id?: string;
          status?: string;
          completed_at?: string | null;
          notes?: string;
          task_id?: string | null;
          event_id?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
      };
      useful_links: {
        Row: {
          id: string;
          user_id: string;
          label: string;
          url: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          label: string;
          url: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          label?: string;
          url?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      notebook_members: {
        Row: {
          notebook_id: string;
          user_id: string;
          role: string;
          invited_by: string | null;
          created_at: string;
        };
        Insert: {
          notebook_id: string;
          user_id: string;
          role?: string;
          invited_by?: string | null;
          created_at?: string;
        };
        Update: {
          notebook_id?: string;
          user_id?: string;
          role?: string;
          invited_by?: string | null;
          created_at?: string;
        };
      };
      notebook_invites: {
        Row: {
          id: string;
          notebook_id: string;
          token: string;
          created_by: string;
          created_at: string;
          expires_at: string;
          revoked_at: string | null;
        };
        Insert: {
          id?: string;
          notebook_id: string;
          token?: string;
          created_by: string;
          created_at?: string;
          expires_at?: string;
          revoked_at?: string | null;
        };
        Update: {
          id?: string;
          notebook_id?: string;
          token?: string;
          created_by?: string;
          created_at?: string;
          expires_at?: string;
          revoked_at?: string | null;
        };
      };
      agent_connections: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          token_prefix: string | null;
          token_hash: string | null;
          oauth_client_id: string | null;
          auth_kind: string;
          scopes: string[];
          created_at: string;
          last_used_at: string | null;
          expires_at: string | null;
          revoked_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          token_prefix?: string | null;
          token_hash?: string | null;
          oauth_client_id?: string | null;
          auth_kind?: string;
          scopes?: string[];
          created_at?: string;
          last_used_at?: string | null;
          expires_at?: string | null;
          revoked_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          token_prefix?: string | null;
          token_hash?: string | null;
          oauth_client_id?: string | null;
          auth_kind?: string;
          scopes?: string[];
          created_at?: string;
          last_used_at?: string | null;
          expires_at?: string | null;
          revoked_at?: string | null;
        };
      };
      agent_runs: {
        Row: {
          id: string;
          user_id: string;
          agent_connection_id: string | null;
          actor_name: string;
          kind: string;
          status: string;
          trigger_source: string;
          summary: string | null;
          stats: Json;
          error: string | null;
          started_at: string;
          finished_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          agent_connection_id?: string | null;
          actor_name?: string;
          kind?: string;
          status?: string;
          trigger_source?: string;
          summary?: string | null;
          stats?: Json;
          error?: string | null;
          started_at?: string;
          finished_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          agent_connection_id?: string | null;
          actor_name?: string;
          kind?: string;
          status?: string;
          trigger_source?: string;
          summary?: string | null;
          stats?: Json;
          error?: string | null;
          started_at?: string;
          finished_at?: string | null;
        };
      };
      agent_actions: {
        Row: {
          id: string;
          user_id: string;
          run_id: string | null;
          agent_connection_id: string | null;
          actor_name: string;
          kind: string;
          title: string;
          rationale: string | null;
          /** Plain-language change lines, rendered as-is in the log. */
          effects: Json;
          /** What was touched, e.g. `{ type: 'task', id: '...' }`. */
          target: Json;
          /** Prior value of every column written - the undo contract. */
          before: Json | null;
          after: Json | null;
          category: string;
          status: string;
          apply_error: string | null;
          undo_error: string | null;
          dedupe_key: string | null;
          created_at: string;
          undone_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          run_id?: string | null;
          agent_connection_id?: string | null;
          actor_name?: string;
          kind: string;
          title: string;
          rationale?: string | null;
          effects?: Json;
          target?: Json;
          before?: Json | null;
          after?: Json | null;
          category?: string;
          status?: string;
          apply_error?: string | null;
          undo_error?: string | null;
          dedupe_key?: string | null;
          created_at?: string;
          undone_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          run_id?: string | null;
          agent_connection_id?: string | null;
          actor_name?: string;
          kind?: string;
          title?: string;
          rationale?: string | null;
          effects?: Json;
          target?: Json;
          before?: Json | null;
          after?: Json | null;
          category?: string;
          status?: string;
          apply_error?: string | null;
          undo_error?: string | null;
          dedupe_key?: string | null;
          created_at?: string;
          undone_at?: string | null;
        };
      };
      agent_memory: {
        Row: {
          id: string;
          user_id: string;
          kind: string;
          key: string;
          content: string;
          source_run_id: string | null;
          confidence: string;
          pinned: boolean;
          created_at: string;
          updated_at: string;
          expires_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind?: string;
          key: string;
          content: string;
          source_run_id?: string | null;
          confidence?: string;
          pinned?: boolean;
          created_at?: string;
          updated_at?: string;
          expires_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          kind?: string;
          key?: string;
          content?: string;
          source_run_id?: string | null;
          confidence?: string;
          pinned?: boolean;
          created_at?: string;
          updated_at?: string;
          expires_at?: string | null;
        };
      };
      agent_briefs: {
        Row: {
          id: string;
          user_id: string;
          run_id: string | null;
          kind: string;
          /** `yyyy-MM-dd` in the owner's profile timezone. */
          brief_date: string;
          body: string;
          stats: Json;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          run_id?: string | null;
          kind: string;
          brief_date: string;
          body: string;
          stats?: Json;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          run_id?: string | null;
          kind?: string;
          brief_date?: string;
          body?: string;
          stats?: Json;
          read_at?: string | null;
          created_at?: string;
        };
      };
    };
    Views: Record<string, never>;
    Functions: {
      set_refinement_progress: {
        Args: { p_note_id: string; p_source_id: string; p_item_kind: RefinementProgressRow['item_kind']; p_item_id: string;
          p_status: RefinementProgressRow['status']; p_expected_updated_at: string | null };
        Returns: RefinementProgressRow;
      };
      apply_agent_email_review_intake: {
        Args: { p_user_id: string; p_run_id: string; p_connection_id: string; p_actor_name: string; p_input: Json };
        Returns: Json;
      };
      review_email_case: {
        Args: { p_case_id: string; p_expected_updated_at: string; p_status: string; p_decision_note: string };
        Returns: EmailReviewCase;
      };
      apply_whoop_action: { Args:{p_user_id:string | null;p_action:string;p_payload?:Json}; Returns:Json };
      read_whoop_personal_context: { Args:{p_user_id:string;p_connection_id:string;p_metadata_only?:boolean}; Returns:Json };
      cleanup_whoop_storage: { Args:Record<string,never>; Returns:undefined };
      set_task_trashed: {
        Args: { p_task_id: string; p_trashed: boolean; p_expected_updated_at: string };
        Returns: Json;
      };
      undo_agent_task_lifecycle_action: {
        Args: { p_action_id: string };
        Returns: undefined;
      };
      apply_outlook_calendar_snapshot: {
        Args: {
          p_user_id: string; p_connection_id: string | null; p_expected_url: string;
          p_timezone: string; p_started_at: string; p_from: string; p_to: string; p_rows: Json;
        };
        Returns: Json;
      };
      apply_agent_workstream_action: {
        Args: { p_user_id: string; p_run_id: string; p_connection_id: string; p_actor_name: string; p_input: Json };
        Returns: Json;
      };
      undo_agent_workstream_action: {
        Args: { p_action_id: string };
        Returns: undefined;
      };
      accept_notebook_invite: {
        Args: { invite_token: string };
        Returns: string;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
