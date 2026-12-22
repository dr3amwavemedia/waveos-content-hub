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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      activity_logs: {
        Row: {
          action: string
          actor_user_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: string
          safe_metadata: NonNullable<Json>
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          safe_metadata?: NonNullable<Json>
          workspace_id?: string | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          safe_metadata?: NonNullable<Json>
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_logs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      approvals: {
        Row: {
          content_item_id: string
          created_at: string
          decided_at: string | null
          decision: Database["public"]["Enums"]["approval_decision"]
          id: string
          note: string | null
          reviewer_id: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          content_item_id: string
          created_at?: string
          decided_at?: string | null
          decision?: Database["public"]["Enums"]["approval_decision"]
          id?: string
          note?: string | null
          reviewer_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          content_item_id?: string
          created_at?: string
          decided_at?: string | null
          decision?: Database["public"]["Enums"]["approval_decision"]
          id?: string
          note?: string | null
          reviewer_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "approvals_content_item_id_fkey"
            columns: ["content_item_id"]
            isOneToOne: false
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approvals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ayrshare_profiles: {
        Row: {
          created_at: string
          id: string
          profile_key: string
          profile_title: string | null
          ref_id: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          profile_key: string
          profile_title?: string | null
          ref_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          profile_key?: string
          profile_title?: string | null
          ref_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ayrshare_profiles_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_profiles: {
        Row: {
          brand_summary: string | null
          business_name: string | null
          created_at: string
          default_ctas: string[]
          default_hashtags: string[]
          emoji_preference: string
          id: string
          industry: string | null
          onboarding_status: string
          preferred_caption_length: string
          preferred_phrases: string | null
          primary_language: string
          primary_services: string | null
          secondary_language: string | null
          service_area: string | null
          target_audience: string | null
          timezone: string | null
          tone_traits: string[]
          updated_at: string
          website: string | null
          words_to_avoid: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          brand_summary?: string | null
          business_name?: string | null
          created_at?: string
          default_ctas?: string[]
          default_hashtags?: string[]
          emoji_preference?: string
          id?: string
          industry?: string | null
          onboarding_status?: string
          preferred_caption_length?: string
          preferred_phrases?: string | null
          primary_language?: string
          primary_services?: string | null
          secondary_language?: string | null
          service_area?: string | null
          target_audience?: string | null
          timezone?: string | null
          tone_traits?: string[]
          updated_at?: string
          website?: string | null
          words_to_avoid?: string | null
          workspace_id: string
        }
        Update: {
          brand_summary?: string | null
          business_name?: string | null
          created_at?: string
          default_ctas?: string[]
          default_hashtags?: string[]
          emoji_preference?: string
          id?: string
          industry?: string | null
          onboarding_status?: string
          preferred_caption_length?: string
          preferred_phrases?: string | null
          primary_language?: string
          primary_services?: string | null
          secondary_language?: string | null
          service_area?: string | null
          target_audience?: string | null
          timezone?: string | null
          tone_traits?: string[]
          updated_at?: string
          website?: string | null
          words_to_avoid?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "brand_profiles_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_categories: {
        Row: {
          category_key: string
          color: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          sort_order: number
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          category_key: string
          color: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          category_key?: string
          color?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_categories_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_color_preferences: {
        Row: {
          category_key: string
          color: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          category_key: string
          color: string
          updated_at?: string
          user_id?: string
          workspace_id: string
        }
        Update: {
          category_key?: string
          color?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_color_preferences_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_plan_items: {
        Row: {
          approval_required: boolean
          campaign_plan_id: string
          content_pillar: string | null
          copy_brief: string | null
          created_at: string
          id: string
          planned_date: string | null
          planned_time: string | null
          platform: string | null
          position: number
          status: string
          updated_at: string
          working_title: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          approval_required?: boolean
          campaign_plan_id: string
          content_pillar?: string | null
          copy_brief?: string | null
          created_at?: string
          id?: string
          planned_date?: string | null
          planned_time?: string | null
          platform?: string | null
          position?: number
          status?: string
          updated_at?: string
          working_title?: string | null
          workspace_id: string
        }
        Update: {
          approval_required?: boolean
          campaign_plan_id?: string
          content_pillar?: string | null
          copy_brief?: string | null
          created_at?: string
          id?: string
          planned_date?: string | null
          planned_time?: string | null
          platform?: string | null
          position?: number
          status?: string
          updated_at?: string
          working_title?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_plan_items_campaign_plan_id_workspace_id_fkey"
            columns: ["campaign_plan_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "campaign_plans"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "campaign_plan_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_plans: {
        Row: {
          approval_required: boolean
          created_at: string
          created_by: string
          end_date: string
          excluded_days: string[]
          goal: string
          id: string
          max_posts: number
          name: string
          platforms: string[]
          posting_hours: string[]
          start_date: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          approval_required?: boolean
          created_at?: string
          created_by?: string
          end_date: string
          excluded_days?: string[]
          goal?: string
          id?: string
          max_posts?: number
          name: string
          platforms?: string[]
          posting_hours?: string[]
          start_date: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          approval_required?: boolean
          created_at?: string
          created_by?: string
          end_date?: string
          excluded_days?: string[]
          goal?: string
          id?: string
          max_posts?: number
          name?: string
          platforms?: string[]
          posting_hours?: string[]
          start_date?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_plans_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_items: {
        Row: {
          active: boolean
          annual_price_cents: number | null
          category: string
          contract_template_id: string | null
          created_at: string
          currency: string
          description: string | null
          id: string
          import_id: string
          import_version: string | null
          item_type: string
          maximum_price_cents: number | null
          minimum_price_cents: number | null
          monthly_price_cents: number | null
          name: string
          price_cents: number | null
          price_display: string | null
          price_note: string | null
          pricing_type: string
          quantity_default: number
          source: string | null
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          annual_price_cents?: number | null
          category: string
          contract_template_id?: string | null
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          import_id: string
          import_version?: string | null
          item_type?: string
          maximum_price_cents?: number | null
          minimum_price_cents?: number | null
          monthly_price_cents?: number | null
          name: string
          price_cents?: number | null
          price_display?: string | null
          price_note?: string | null
          pricing_type?: string
          quantity_default?: number
          source?: string | null
          unit?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          annual_price_cents?: number | null
          category?: string
          contract_template_id?: string | null
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          import_id?: string
          import_version?: string | null
          item_type?: string
          maximum_price_cents?: number | null
          minimum_price_cents?: number | null
          monthly_price_cents?: number | null
          name?: string
          price_cents?: number | null
          price_display?: string | null
          price_note?: string | null
          pricing_type?: string
          quantity_default?: number
          source?: string | null
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalog_items_contract_template_id_fkey"
            columns: ["contract_template_id"]
            isOneToOne: false
            referencedRelation: "document_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      client_checklist_items: {
        Row: {
          checklist_type: string
          completed_at: string | null
          completed_by: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_at: string | null
          id: string
          sort_order: number
          status: string
          title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          checklist_type?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          sort_order?: number
          status?: string
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          checklist_type?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          sort_order?: number
          status?: string
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_checklist_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_contact_preferences: {
        Row: {
          best_time: string | null
          contact_email: string | null
          contact_phone: string | null
          preferred_method: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          best_time?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          preferred_method?: string
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          best_time?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          preferred_method?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_contact_preferences_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_contracts: {
        Row: {
          contract_data: NonNullable<Json>
          created_at: string
          created_by: string | null
          description: string | null
          expires_at: string | null
          hosted_url: string | null
          id: string
          provider: string
          provider_document_id: string | null
          provider_status_checked_at: string | null
          published_at: string | null
          sent_at: string | null
          signed_at: string | null
          signer_email: string | null
          signer_name: string | null
          source_template_id: string | null
          source_template_version: number | null
          status: string
          title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          contract_data?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          description?: string | null
          expires_at?: string | null
          hosted_url?: string | null
          id?: string
          provider?: string
          provider_document_id?: string | null
          provider_status_checked_at?: string | null
          published_at?: string | null
          sent_at?: string | null
          signed_at?: string | null
          signer_email?: string | null
          signer_name?: string | null
          source_template_id?: string | null
          source_template_version?: number | null
          status?: string
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          contract_data?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          description?: string | null
          expires_at?: string | null
          hosted_url?: string | null
          id?: string
          provider?: string
          provider_document_id?: string | null
          provider_status_checked_at?: string | null
          published_at?: string | null
          sent_at?: string | null
          signed_at?: string | null
          signer_email?: string | null
          signer_name?: string | null
          source_template_id?: string | null
          source_template_version?: number | null
          status?: string
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_contracts_source_template_id_fkey"
            columns: ["source_template_id"]
            isOneToOne: false
            referencedRelation: "document_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_contracts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_deliveries: {
        Row: {
          created_at: string
          created_by: string | null
          delivered_at: string
          description: string | null
          id: string
          is_pinned: boolean
          kind: Database["public"]["Enums"]["delivery_kind"]
          title: string
          updated_at: string
          url: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          delivered_at?: string
          description?: string | null
          id?: string
          is_pinned?: boolean
          kind?: Database["public"]["Enums"]["delivery_kind"]
          title: string
          updated_at?: string
          url: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          delivered_at?: string
          description?: string | null
          id?: string
          is_pinned?: boolean
          kind?: Database["public"]["Enums"]["delivery_kind"]
          title?: string
          updated_at?: string
          url?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_deliveries_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_form_responses: {
        Row: {
          answers: NonNullable<Json>
          form_id: string
          form_version: number
          id: string
          submitted_at: string
          submitted_by: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          form_id: string
          form_version?: number
          id?: string
          submitted_at?: string
          submitted_by?: string | null
          workspace_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          form_id?: string
          form_version?: number
          id?: string
          submitted_at?: string
          submitted_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_form_responses_form_id_fkey"
            columns: ["form_id"]
            isOneToOne: false
            referencedRelation: "client_forms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_form_responses_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_forms: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          due_at: string | null
          fields: NonNullable<Json>
          id: string
          published_at: string | null
          status: string
          template_id: string | null
          title: string
          updated_at: string
          version: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_at?: string | null
          fields?: NonNullable<Json>
          id?: string
          published_at?: string | null
          status?: string
          template_id?: string | null
          title: string
          updated_at?: string
          version?: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_at?: string | null
          fields?: NonNullable<Json>
          id?: string
          published_at?: string | null
          status?: string
          template_id?: string | null
          title?: string
          updated_at?: string
          version?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_forms_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "document_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_forms_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_invoices: {
        Row: {
          amount_cents: number | null
          amount_paid_cents: number
          billing_month: string | null
          checkout_payment_cents: number | null
          checkout_payment_type: string
          created_at: string
          created_by: string | null
          currency: string
          delivery_lock_enabled: boolean
          description: string | null
          discount_memo: string | null
          discount_name: string | null
          discount_type: string | null
          discount_value: number | null
          due_at: string | null
          hosted_url: string | null
          id: string
          issued_at: string
          last_reminder_at: string | null
          line_items: NonNullable<Json>
          number: string | null
          paid_at: string | null
          payment_plan: string
          payment_provider: string
          processing_fee_at_checkout: boolean
          provider_payment_id: string | null
          provider_session_id: string | null
          published_at: string | null
          refund_flagged_at: string | null
          service_fee_cents: number
          service_fee_percent: number
          status: Database["public"]["Enums"]["invoice_status"]
          subtotal_cents: number | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number | null
          amount_paid_cents?: number
          billing_month?: string | null
          checkout_payment_cents?: number | null
          checkout_payment_type?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          delivery_lock_enabled?: boolean
          description?: string | null
          discount_memo?: string | null
          discount_name?: string | null
          discount_type?: string | null
          discount_value?: number | null
          due_at?: string | null
          hosted_url?: string | null
          id?: string
          issued_at?: string
          last_reminder_at?: string | null
          line_items?: NonNullable<Json>
          number?: string | null
          paid_at?: string | null
          payment_plan?: string
          payment_provider?: string
          processing_fee_at_checkout?: boolean
          provider_payment_id?: string | null
          provider_session_id?: string | null
          published_at?: string | null
          refund_flagged_at?: string | null
          service_fee_cents?: number
          service_fee_percent?: number
          status?: Database["public"]["Enums"]["invoice_status"]
          subtotal_cents?: number | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          amount_cents?: number | null
          amount_paid_cents?: number
          billing_month?: string | null
          checkout_payment_cents?: number | null
          checkout_payment_type?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          delivery_lock_enabled?: boolean
          description?: string | null
          discount_memo?: string | null
          discount_name?: string | null
          discount_type?: string | null
          discount_value?: number | null
          due_at?: string | null
          hosted_url?: string | null
          id?: string
          issued_at?: string
          last_reminder_at?: string | null
          line_items?: NonNullable<Json>
          number?: string | null
          paid_at?: string | null
          payment_plan?: string
          payment_provider?: string
          processing_fee_at_checkout?: boolean
          provider_payment_id?: string | null
          provider_session_id?: string | null
          published_at?: string | null
          refund_flagged_at?: string | null
          service_fee_cents?: number
          service_fee_percent?: number
          status?: Database["public"]["Enums"]["invoice_status"]
          subtotal_cents?: number | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_invoices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_request_internal_notes: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          request_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          request_id: string
          workspace_id: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          request_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_request_internal_notes_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "client_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_request_internal_notes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_requests: {
        Row: {
          created_at: string
          created_by: string | null
          decision: Database["public"]["Enums"]["approval_decision"]
          description: string | null
          due_at: string | null
          id: string
          request_type: string
          responded_at: string | null
          responded_by: string | null
          response_note: string | null
          title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          decision?: Database["public"]["Enums"]["approval_decision"]
          description?: string | null
          due_at?: string | null
          id?: string
          request_type?: string
          responded_at?: string | null
          responded_by?: string | null
          response_note?: string | null
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decision?: Database["public"]["Enums"]["approval_decision"]
          description?: string | null
          due_at?: string | null
          id?: string
          request_type?: string
          responded_at?: string | null
          responded_by?: string | null
          response_note?: string | null
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_requests_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          author_id: string | null
          body: string
          content_item_id: string
          created_at: string
          id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body: string
          content_item_id: string
          created_at?: string
          id?: string
          workspace_id: string
        }
        Update: {
          author_id?: string | null
          body?: string
          content_item_id?: string
          created_at?: string
          id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_content_item_id_fkey"
            columns: ["content_item_id"]
            isOneToOne: false
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      competitive_reports: {
        Row: {
          competitor_id: string
          confidence: number | null
          created_at: string
          created_by: string
          id: string
          methodology: string
          metrics: NonNullable<Json>
          score: number | null
          title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          competitor_id: string
          confidence?: number | null
          created_at?: string
          created_by?: string
          id?: string
          methodology?: string
          metrics?: NonNullable<Json>
          score?: number | null
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          competitor_id?: string
          confidence?: number | null
          created_at?: string
          created_by?: string
          id?: string
          methodology?: string
          metrics?: NonNullable<Json>
          score?: number | null
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitive_reports_competitor_id_workspace_id_fkey"
            columns: ["competitor_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "competitors"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "competitive_reports_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      competitors: {
        Row: {
          created_at: string
          created_by: string
          id: string
          name: string
          notes: string | null
          social_handles: NonNullable<Json>
          updated_at: string
          website_url: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          id?: string
          name: string
          notes?: string | null
          social_handles?: NonNullable<Json>
          updated_at?: string
          website_url?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          notes?: string | null
          social_handles?: NonNullable<Json>
          updated_at?: string
          website_url?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitors_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      content_item_internal_notes: {
        Row: {
          content_item_id: string
          created_at: string
          notes: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content_item_id: string
          created_at?: string
          notes?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content_item_id?: string
          created_at?: string
          notes?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "content_item_internal_notes_content_item_id_fkey"
            columns: ["content_item_id"]
            isOneToOne: true
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
        ]
      }
      content_items: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          created_by: string | null
          first_published_url: string | null
          hashtags: string[]
          id: string
          media_asset_ids: string[]
          metadata: NonNullable<Json>
          primary_caption: string | null
          published_at: string | null
          scheduled_at: string | null
          status: Database["public"]["Enums"]["content_status"]
          timezone: string
          title: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          first_published_url?: string | null
          hashtags?: string[]
          id?: string
          media_asset_ids?: string[]
          metadata?: NonNullable<Json>
          primary_caption?: string | null
          published_at?: string | null
          scheduled_at?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          timezone?: string
          title?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          created_by?: string | null
          first_published_url?: string | null
          hashtags?: string[]
          id?: string
          media_asset_ids?: string[]
          metadata?: NonNullable<Json>
          primary_caption?: string | null
          published_at?: string | null
          scheduled_at?: string | null
          status?: Database["public"]["Enums"]["content_status"]
          timezone?: string
          title?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      contract_signature_archive: {
        Row: {
          audit_evidence: NonNullable<Json>
          byte_size: number
          completed_at: string
          content_hash: string
          contract_data: NonNullable<Json>
          contract_id: string
          created_at: string
          id: string
          provider: string
          provider_document_id: string
          rendered_text: string | null
          storage_path: string
          template_version: number | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          audit_evidence?: NonNullable<Json>
          byte_size: number
          completed_at: string
          content_hash: string
          contract_data?: NonNullable<Json>
          contract_id: string
          created_at?: string
          id?: string
          provider: string
          provider_document_id: string
          rendered_text?: string | null
          storage_path: string
          template_version?: number | null
          workspace_id: string
        }
        Update: {
          audit_evidence?: NonNullable<Json>
          byte_size?: number
          completed_at?: string
          content_hash?: string
          contract_data?: NonNullable<Json>
          contract_id?: string
          created_at?: string
          id?: string
          provider?: string
          provider_document_id?: string
          rendered_text?: string | null
          storage_path?: string
          template_version?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contract_signature_archive_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: false
            referencedRelation: "client_contracts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contract_signature_archive_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      creative_designs: {
        Row: {
          created_at: string
          created_by: string
          document: NonNullable<Json>
          format: string
          id: string
          name: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          document?: NonNullable<Json>
          format: string
          id?: string
          name: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          document?: NonNullable<Json>
          format?: string
          id?: string
          name?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "creative_designs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_accounts: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          archived_at: string | null
          assigned_to: string | null
          business_name: string
          city: string | null
          converted_at: string | null
          country: string
          created_at: string
          created_by: string
          email: string | null
          estimated_value_cents: number | null
          id: string
          industry: string | null
          interested_services: string[]
          last_contacted_at: string | null
          lead_source: string | null
          linked_workspace_id: string | null
          next_follow_up_at: string | null
          phone: string | null
          postal_code: string | null
          preferred_contact_method: string | null
          priority: Database["public"]["Enums"]["crm_priority"]
          referral_name: string | null
          social_links: NonNullable<Json>
          stage: Database["public"]["Enums"]["crm_pipeline_stage"]
          state: string | null
          updated_at: string
          updated_by: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          archived_at?: string | null
          assigned_to?: string | null
          business_name: string
          city?: string | null
          converted_at?: string | null
          country?: string
          created_at?: string
          created_by?: string
          email?: string | null
          estimated_value_cents?: number | null
          id?: string
          industry?: string | null
          interested_services?: string[]
          last_contacted_at?: string | null
          lead_source?: string | null
          linked_workspace_id?: string | null
          next_follow_up_at?: string | null
          phone?: string | null
          postal_code?: string | null
          preferred_contact_method?: string | null
          priority?: Database["public"]["Enums"]["crm_priority"]
          referral_name?: string | null
          social_links?: NonNullable<Json>
          stage?: Database["public"]["Enums"]["crm_pipeline_stage"]
          state?: string | null
          updated_at?: string
          updated_by?: string | null
          website?: string | null
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          archived_at?: string | null
          assigned_to?: string | null
          business_name?: string
          city?: string | null
          converted_at?: string | null
          country?: string
          created_at?: string
          created_by?: string
          email?: string | null
          estimated_value_cents?: number | null
          id?: string
          industry?: string | null
          interested_services?: string[]
          last_contacted_at?: string | null
          lead_source?: string | null
          linked_workspace_id?: string | null
          next_follow_up_at?: string | null
          phone?: string | null
          postal_code?: string | null
          preferred_contact_method?: string | null
          priority?: Database["public"]["Enums"]["crm_priority"]
          referral_name?: string | null
          social_links?: NonNullable<Json>
          stage?: Database["public"]["Enums"]["crm_pipeline_stage"]
          state?: string | null
          updated_at?: string
          updated_by?: string | null
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_accounts_linked_workspace_id_fkey"
            columns: ["linked_workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_activities: {
        Row: {
          account_id: string
          activity_type: string
          actor_id: string | null
          created_at: string
          id: string
          occurred_at: string
          safe_metadata: NonNullable<Json>
          summary: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          activity_type: string
          actor_id?: string | null
          created_at?: string
          id?: string
          occurred_at?: string
          safe_metadata?: NonNullable<Json>
          summary: string
        }
        Update: {
          account_id?: string
          activity_type?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          occurred_at?: string
          safe_metadata?: NonNullable<Json>
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_activities_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "crm_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_contacts: {
        Row: {
          account_id: string
          created_at: string
          created_by: string
          email: string | null
          first_name: string
          id: string
          is_primary: boolean
          job_title: string | null
          last_name: string | null
          phone: string | null
          preferred_contact_method: string | null
          social_links: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          created_by?: string
          email?: string | null
          first_name: string
          id?: string
          is_primary?: boolean
          job_title?: string | null
          last_name?: string | null
          phone?: string | null
          preferred_contact_method?: string | null
          social_links?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          account_id?: string
          created_at?: string
          created_by?: string
          email?: string | null
          first_name?: string
          id?: string
          is_primary?: boolean
          job_title?: string | null
          last_name?: string | null
          phone?: string | null
          preferred_contact_method?: string | null
          social_links?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_contacts_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "crm_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_notes: {
        Row: {
          account_id: string
          author_id: string
          body: string
          created_at: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          author_id?: string
          body: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          author_id?: string
          body?: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_notes_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "crm_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_tasks: {
        Row: {
          account_id: string | null
          assigned_to: string | null
          completed_at: string | null
          created_at: string
          created_by: string
          description: string | null
          due_at: string | null
          id: string
          priority: Database["public"]["Enums"]["crm_priority"]
          status: Database["public"]["Enums"]["crm_task_status"]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          assigned_to?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          due_at?: string | null
          id?: string
          priority?: Database["public"]["Enums"]["crm_priority"]
          status?: Database["public"]["Enums"]["crm_task_status"]
          title: string
          updated_at?: string
        }
        Update: {
          account_id?: string | null
          assigned_to?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          due_at?: string | null
          id?: string
          priority?: Database["public"]["Enums"]["crm_priority"]
          status?: Database["public"]["Enums"]["crm_task_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_tasks_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "crm_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_payment_holds: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          reason: string | null
          release_condition: string
          released_at: string | null
          released_by: string | null
          scope: string
          target_id: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          reason?: string | null
          release_condition?: string
          released_at?: string | null
          released_by?: string | null
          scope?: string
          target_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          reason?: string | null
          release_condition?: string
          released_at?: string | null
          released_by?: string | null
          scope?: string
          target_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_payment_holds_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_review_links: {
        Row: {
          created_at: string
          created_by: string | null
          delivery_id: string | null
          expires_at: string
          id: string
          last_opened_at: string | null
          open_count: number
          revoked_at: string | null
          revoked_by: string | null
          token_hash: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          delivery_id?: string | null
          expires_at?: string
          id?: string
          last_opened_at?: string | null
          open_count?: number
          revoked_at?: string | null
          revoked_by?: string | null
          token_hash: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          delivery_id?: string | null
          expires_at?: string
          id?: string
          last_opened_at?: string | null
          open_count?: number
          revoked_at?: string | null
          revoked_by?: string | null
          token_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_review_links_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "client_deliveries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_review_links_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      document_templates: {
        Row: {
          body: NonNullable<Json>
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          import_id: string | null
          is_active: boolean
          kind: string
          name: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          body?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          import_id?: string | null
          is_active?: boolean
          kind: string
          name: string
          updated_at?: string
          version?: number
        }
        Update: {
          body?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          import_id?: string | null
          is_active?: boolean
          kind?: string
          name?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      email_automation_deliveries: {
        Row: {
          created_at: string
          entity_id: string
          entity_type: string
          error_message: string | null
          id: string
          provider_message_id: string | null
          recipient_email: string
          reminder_day: number
          status: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity_id: string
          entity_type: string
          error_message?: string | null
          id?: string
          provider_message_id?: string | null
          recipient_email: string
          reminder_day: number
          status: string
          workspace_id?: string | null
        }
        Update: {
          created_at?: string
          entity_id?: string
          entity_type?: string
          error_message?: string | null
          id?: string
          provider_message_id?: string | null
          recipient_email?: string
          reminder_day?: number
          status?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_automation_deliveries_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      email_automation_settings: {
        Row: {
          client_notifications_enabled: boolean
          id: boolean
          invoice_reminders_enabled: boolean
          project_reminders_enabled: boolean
          staff_notifications_enabled: boolean
          updated_at: string
          updated_by: string | null
          upload_notifications_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          client_notifications_enabled?: boolean
          id?: boolean
          invoice_reminders_enabled?: boolean
          project_reminders_enabled?: boolean
          staff_notifications_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          upload_notifications_enabled?: boolean
        }
        Update: {
          client_notifications_enabled?: boolean
          id?: boolean
          invoice_reminders_enabled?: boolean
          project_reminders_enabled?: boolean
          staff_notifications_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          upload_notifications_enabled?: boolean
        }
        Relationships: []
      }
      expense_receipts: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          currency: string
          file_path: string | null
          id: string
          note: string | null
          project_id: string | null
          shared_at: string | null
          shared_with_client: boolean
          spent_on: string
          updated_at: string
          vendor: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          currency?: string
          file_path?: string | null
          id?: string
          note?: string | null
          project_id?: string | null
          shared_at?: string | null
          shared_with_client?: boolean
          spent_on?: string
          updated_at?: string
          vendor: string
          workspace_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          file_path?: string | null
          id?: string
          note?: string | null
          project_id?: string | null
          shared_at?: string | null
          shared_with_client?: boolean
          spent_on?: string
          updated_at?: string
          vendor?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_receipts_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_receipts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      external_media_connections: {
        Row: {
          access_token_encrypted: string
          account_email: string | null
          created_at: string
          created_by: string | null
          external_account_id: string
          id: string
          provider: string
          refresh_token_encrypted: string | null
          scopes: string
          token_expires_at: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          access_token_encrypted: string
          account_email?: string | null
          created_at?: string
          created_by?: string | null
          external_account_id: string
          id?: string
          provider: string
          refresh_token_encrypted?: string | null
          scopes?: string
          token_expires_at?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          access_token_encrypted?: string
          account_email?: string | null
          created_at?: string
          created_by?: string | null
          external_account_id?: string
          id?: string
          provider?: string
          refresh_token_encrypted?: string | null
          scopes?: string
          token_expires_at?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_media_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      external_media_oauth_states: {
        Row: {
          code_verifier: string
          created_at: string
          expires_at: string
          flow_kind: string
          provider: string
          return_path: string | null
          state: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code_verifier: string
          created_at?: string
          expires_at: string
          flow_kind?: string
          provider: string
          return_path?: string | null
          state: string
          user_id: string
          workspace_id: string
        }
        Update: {
          code_verifier?: string
          created_at?: string
          expires_at?: string
          flow_kind?: string
          provider?: string
          return_path?: string | null
          state?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "external_media_oauth_states_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      frameio_oauth_states: {
        Row: {
          created_at: string
          expires_at: string
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          state: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      frameio_service_connections: {
        Row: {
          access_token_encrypted: string
          account_email: string | null
          connected_by: string | null
          created_at: string
          external_user_id: string
          id: boolean
          refresh_token_encrypted: string
          scopes: string
          token_expires_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token_encrypted: string
          account_email?: string | null
          connected_by?: string | null
          created_at?: string
          external_user_id: string
          id?: boolean
          refresh_token_encrypted: string
          scopes?: string
          token_expires_at: string
          updated_at?: string
        }
        Update: {
          access_token_encrypted?: string
          account_email?: string | null
          connected_by?: string | null
          created_at?: string
          external_user_id?: string
          id?: boolean
          refresh_token_encrypted?: string
          scopes?: string
          token_expires_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      global_invoice_number_counter: {
        Row: {
          last_value: number
          pad_width: number
          prefix: string
          singleton: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          last_value: number
          pad_width: number
          prefix: string
          singleton?: boolean
          updated_at?: string
        }
        Update: {
          last_value?: number
          pad_width?: number
          prefix?: string
          singleton?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      invites: {
        Row: {
          accepted_at: string | null
          app_role: Database["public"]["Enums"]["app_role"]
          created_at: string
          email: string
          expires_at: string
          first_name: string | null
          id: string
          invited_by: string | null
          last_name: string | null
          last_sent_at: string
          resend_count: number
          revoked_at: string | null
          revoked_by: string | null
          staff_type: Database["public"]["Enums"]["staff_type"] | null
          status: Database["public"]["Enums"]["invite_status"]
          token: string
          token_hash: string | null
          updated_at: string
          workspace_id: string | null
          workspace_role: Database["public"]["Enums"]["workspace_member_role"]
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          app_role?: Database["public"]["Enums"]["app_role"]
          created_at?: string
          email: string
          expires_at?: string
          first_name?: string | null
          id?: string
          invited_by?: string | null
          last_name?: string | null
          last_sent_at?: string
          resend_count?: number
          revoked_at?: string | null
          revoked_by?: string | null
          staff_type?: Database["public"]["Enums"]["staff_type"] | null
          status?: Database["public"]["Enums"]["invite_status"]
          token: string
          token_hash?: string | null
          updated_at?: string
          workspace_id?: string | null
          workspace_role?: Database["public"]["Enums"]["workspace_member_role"]
        }
        Update: {
          accepted_at?: string | null
          app_role?: Database["public"]["Enums"]["app_role"]
          created_at?: string
          email?: string
          expires_at?: string
          first_name?: string | null
          id?: string
          invited_by?: string | null
          last_name?: string | null
          last_sent_at?: string
          resend_count?: number
          revoked_at?: string | null
          revoked_by?: string | null
          staff_type?: Database["public"]["Enums"]["staff_type"] | null
          status?: Database["public"]["Enums"]["invite_status"]
          token?: string
          token_hash?: string | null
          updated_at?: string
          workspace_id?: string | null
          workspace_role?: Database["public"]["Enums"]["workspace_member_role"]
        }
        Relationships: [
          {
            foreignKeyName: "invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_autopay_schedules: {
        Row: {
          amount_cents: number
          authorized_at: string | null
          charge_at: string
          created_at: string
          created_by: string | null
          currency: string
          current_invoice_id: string | null
          description: string | null
          enabled: boolean
          frequency: string
          id: string
          last_attempt_at: string | null
          last_error: string | null
          last_succeeded_at: string | null
          service_fee_cents: number
          service_fee_percent: number
          source_invoice_id: string
          status: string
          stripe_customer_id: string | null
          stripe_last_payment_intent_id: string | null
          stripe_payment_method_id: string | null
          stripe_setup_session_id: string | null
          timezone: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          authorized_at?: string | null
          charge_at: string
          created_at?: string
          created_by?: string | null
          currency?: string
          current_invoice_id?: string | null
          description?: string | null
          enabled?: boolean
          frequency?: string
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_succeeded_at?: string | null
          service_fee_cents?: number
          service_fee_percent?: number
          source_invoice_id: string
          status?: string
          stripe_customer_id?: string | null
          stripe_last_payment_intent_id?: string | null
          stripe_payment_method_id?: string | null
          stripe_setup_session_id?: string | null
          timezone?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          amount_cents?: number
          authorized_at?: string | null
          charge_at?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          current_invoice_id?: string | null
          description?: string | null
          enabled?: boolean
          frequency?: string
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_succeeded_at?: string | null
          service_fee_cents?: number
          service_fee_percent?: number
          source_invoice_id?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_last_payment_intent_id?: string | null
          stripe_payment_method_id?: string | null
          stripe_setup_session_id?: string | null
          timezone?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_autopay_schedules_current_invoice_id_fkey"
            columns: ["current_invoice_id"]
            isOneToOne: false
            referencedRelation: "client_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_autopay_schedules_source_invoice_id_fkey"
            columns: ["source_invoice_id"]
            isOneToOne: true
            referencedRelation: "client_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_autopay_schedules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_delivery_locks: {
        Row: {
          created_at: string
          delivery_id: string
          invoice_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_id: string
          invoice_id: string
        }
        Update: {
          created_at?: string
          delivery_id?: string
          invoice_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_delivery_locks_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "client_deliveries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_delivery_locks_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "client_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_number_counters: {
        Row: {
          last_value: number
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          last_value?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          last_value?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_number_counters_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      media_assets: {
        Row: {
          archived_at: string | null
          created_at: string
          duration_seconds: number | null
          external_file_id: string | null
          external_parent_id: string | null
          folder_id: string | null
          height: number | null
          id: string
          last_accessibility_check: string | null
          mime_type: string
          name: string
          private_storage_path: string | null
          publishing_status: Database["public"]["Enums"]["media_publishing_status"]
          publishing_storage_path: string | null
          publishing_url: string | null
          publishing_url_created_at: string | null
          publishing_url_expires_at: string | null
          size_bytes: number
          source_metadata: NonNullable<Json>
          source_provider: string
          source_web_url: string | null
          storage_path: string | null
          tags: string[]
          thumbnail_url: string | null
          updated_at: string
          uploaded_by: string | null
          width: number | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          duration_seconds?: number | null
          external_file_id?: string | null
          external_parent_id?: string | null
          folder_id?: string | null
          height?: number | null
          id?: string
          last_accessibility_check?: string | null
          mime_type: string
          name: string
          private_storage_path?: string | null
          publishing_status?: Database["public"]["Enums"]["media_publishing_status"]
          publishing_storage_path?: string | null
          publishing_url?: string | null
          publishing_url_created_at?: string | null
          publishing_url_expires_at?: string | null
          size_bytes?: number
          source_metadata?: NonNullable<Json>
          source_provider?: string
          source_web_url?: string | null
          storage_path?: string | null
          tags?: string[]
          thumbnail_url?: string | null
          updated_at?: string
          uploaded_by?: string | null
          width?: number | null
          workspace_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          duration_seconds?: number | null
          external_file_id?: string | null
          external_parent_id?: string | null
          folder_id?: string | null
          height?: number | null
          id?: string
          last_accessibility_check?: string | null
          mime_type?: string
          name?: string
          private_storage_path?: string | null
          publishing_status?: Database["public"]["Enums"]["media_publishing_status"]
          publishing_storage_path?: string | null
          publishing_url?: string | null
          publishing_url_created_at?: string | null
          publishing_url_expires_at?: string | null
          size_bytes?: number
          source_metadata?: NonNullable<Json>
          source_provider?: string
          source_web_url?: string | null
          storage_path?: string | null
          tags?: string[]
          thumbnail_url?: string | null
          updated_at?: string
          uploaded_by?: string | null
          width?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_assets_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "media_folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "media_assets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      media_folders: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          parent_folder_id: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          parent_folder_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          parent_folder_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_folders_parent_folder_id_fkey"
            columns: ["parent_folder_id"]
            isOneToOne: false
            referencedRelation: "media_folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "media_folders_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      media_transcripts: {
        Row: {
          attempt_count: number
          audio_seconds: number | null
          audio_source: string | null
          completed_at: string | null
          created_at: string
          edited_at: string | null
          edited_by: string | null
          edited_segments: Json | null
          edited_text: string | null
          error_code: string | null
          error_message: string | null
          has_timestamps: boolean
          id: string
          key_moments: NonNullable<Json>
          language: string | null
          media_asset_id: string
          model: string | null
          provider: string | null
          requested_by: string | null
          segments: NonNullable<Json>
          started_at: string | null
          status: string
          transcript_text: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          audio_seconds?: number | null
          audio_source?: string | null
          completed_at?: string | null
          created_at?: string
          edited_at?: string | null
          edited_by?: string | null
          edited_segments?: Json | null
          edited_text?: string | null
          error_code?: string | null
          error_message?: string | null
          has_timestamps?: boolean
          id?: string
          key_moments?: NonNullable<Json>
          language?: string | null
          media_asset_id: string
          model?: string | null
          provider?: string | null
          requested_by?: string | null
          segments?: NonNullable<Json>
          started_at?: string | null
          status?: string
          transcript_text?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          attempt_count?: number
          audio_seconds?: number | null
          audio_source?: string | null
          completed_at?: string | null
          created_at?: string
          edited_at?: string | null
          edited_by?: string | null
          edited_segments?: Json | null
          edited_text?: string | null
          error_code?: string | null
          error_message?: string | null
          has_timestamps?: boolean
          id?: string
          key_moments?: NonNullable<Json>
          language?: string | null
          media_asset_id?: string
          model?: string | null
          provider?: string | null
          requested_by?: string | null
          segments?: NonNullable<Json>
          started_at?: string | null
          status?: string
          transcript_text?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_transcripts_media_asset_id_fkey"
            columns: ["media_asset_id"]
            isOneToOne: true
            referencedRelation: "media_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "media_transcripts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["notification_kind"]
          link: string | null
          read_at: string | null
          title: string
          user_id: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["notification_kind"]
          link?: string | null
          read_at?: string | null
          title: string
          user_id: string
          workspace_id?: string | null
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["notification_kind"]
          link?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      os_account_support_requests: {
        Row: {
          created_at: string
          delivery_error: string | null
          delivery_status: string
          detail: string | null
          email: string
          id: string
          request_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_error?: string | null
          delivery_status?: string
          detail?: string | null
          email: string
          id?: string
          request_type: string
        }
        Update: {
          created_at?: string
          delivery_error?: string | null
          delivery_status?: string
          detail?: string | null
          email?: string
          id?: string
          request_type?: string
        }
        Relationships: []
      }
      os_promo_codes: {
        Row: {
          bonus_trial_days: number
          code: string
          color_theme: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          is_active: boolean
          max_redemptions: number
          name: string
          redemption_count: number
          starts_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bonus_trial_days: number
          code: string
          color_theme?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_redemptions: number
          name: string
          redemption_count?: number
          starts_at?: string
          updated_at?: string
        }
        Update: {
          bonus_trial_days?: number
          code?: string
          color_theme?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_redemptions?: number
          name?: string
          redemption_count?: number
          starts_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      os_promo_redemptions: {
        Row: {
          bonus_trial_days: number
          id: string
          promo_code_id: string
          redeemed_at: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          bonus_trial_days: number
          id?: string
          promo_code_id: string
          redeemed_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          bonus_trial_days?: number
          id?: string
          promo_code_id?: string
          redeemed_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "os_promo_redemptions_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "os_promo_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "os_promo_redemptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      outlook_connections: {
        Row: {
          access_token_encrypted: string
          created_at: string
          email: string
          microsoft_user_id: string
          refresh_token_encrypted: string
          scopes: string
          token_expires_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access_token_encrypted: string
          created_at?: string
          email: string
          microsoft_user_id: string
          refresh_token_encrypted: string
          scopes: string
          token_expires_at: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token_encrypted?: string
          created_at?: string
          email?: string
          microsoft_user_id?: string
          refresh_token_encrypted?: string
          scopes?: string
          token_expires_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      outlook_oauth_states: {
        Row: {
          code_verifier: string
          created_at: string
          expires_at: string
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_verifier: string
          created_at?: string
          expires_at: string
          state: string
          user_id: string
        }
        Update: {
          code_verifier?: string
          created_at?: string
          expires_at?: string
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      payment_ledger: {
        Row: {
          amount_cents: number
          created_at: string
          created_by: string | null
          currency: string
          description: string | null
          external_id: string
          id: string
          import_batch_id: string | null
          invoice_id: string | null
          kind: string
          occurred_at: string
          processing_fee_cents: number
          source: string
          status: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          external_id: string
          id?: string
          import_batch_id?: string | null
          invoice_id?: string | null
          kind: string
          occurred_at: string
          processing_fee_cents?: number
          source: string
          status?: string
          workspace_id?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          external_id?: string
          id?: string
          import_batch_id?: string | null
          invoice_id?: string | null
          kind?: string
          occurred_at?: string
          processing_fee_cents?: number
          source?: string
          status?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_ledger_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "client_invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_ledger_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      post_variants: {
        Row: {
          caption: string
          content_item_id: string
          created_at: string
          enabled: boolean
          hashtags: string[]
          id: string
          platform: Database["public"]["Enums"]["social_platform"]
          platform_options: NonNullable<Json>
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          caption?: string
          content_item_id: string
          created_at?: string
          enabled?: boolean
          hashtags?: string[]
          id?: string
          platform: Database["public"]["Enums"]["social_platform"]
          platform_options?: NonNullable<Json>
          updated_at?: string
          workspace_id: string
        }
        Update: {
          caption?: string
          content_item_id?: string
          created_at?: string
          enabled?: boolean
          hashtags?: string[]
          id?: string
          platform?: Database["public"]["Enums"]["social_platform"]
          platform_options?: NonNullable<Json>
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_variants_content_item_id_fkey"
            columns: ["content_item_id"]
            isOneToOne: false
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_variants_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      product_releases: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          link_url: string | null
          published_at: string | null
          summary: string
          target_client_tiers: string[]
          target_data_sources: string[]
          target_public_plans: string[]
          target_workspace_roles: string[]
          title: string
          updated_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          link_url?: string | null
          published_at?: string | null
          summary: string
          target_client_tiers?: string[]
          target_data_sources?: string[]
          target_public_plans?: string[]
          target_workspace_roles?: string[]
          title: string
          updated_at?: string
          version: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          link_url?: string | null
          published_at?: string | null
          summary?: string
          target_client_tiers?: string[]
          target_data_sources?: string[]
          target_public_plans?: string[]
          target_workspace_roles?: string[]
          title?: string
          updated_at?: string
          version?: string
        }
        Relationships: []
      }
      production_checklist_items: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          item_key: string
          label: string
          project_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          item_key: string
          label: string
          project_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          item_key?: string
          label?: string
          project_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_checklist_items_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "production_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      production_projects: {
        Row: {
          assigned_to: string | null
          checked_in_at: string | null
          checked_in_by: string | null
          checked_out_at: string | null
          checked_out_by: string | null
          client_snapshot: NonNullable<Json>
          client_synced_at: string
          created_at: string
          created_by: string
          crm_account_id: string
          id: string
          location: string | null
          production_notes: string | null
          scheduled_at: string | null
          status: string
          title: string
          updated_at: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          checked_in_at?: string | null
          checked_in_by?: string | null
          checked_out_at?: string | null
          checked_out_by?: string | null
          client_snapshot?: NonNullable<Json>
          client_synced_at?: string
          created_at?: string
          created_by?: string
          crm_account_id: string
          id?: string
          location?: string | null
          production_notes?: string | null
          scheduled_at?: string | null
          status?: string
          title: string
          updated_at?: string
          workspace_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          checked_in_at?: string | null
          checked_in_by?: string | null
          checked_out_at?: string | null
          checked_out_by?: string | null
          client_snapshot?: NonNullable<Json>
          client_synced_at?: string
          created_at?: string
          created_by?: string
          crm_account_id?: string
          id?: string
          location?: string | null
          production_notes?: string | null
          scheduled_at?: string | null
          status?: string
          title?: string
          updated_at?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_projects_crm_account_id_fkey"
            columns: ["crm_account_id"]
            isOneToOne: false
            referencedRelation: "crm_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_projects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      production_vision_boards: {
        Row: {
          created_at: string
          created_by: string
          id: string
          pages: NonNullable<Json>
          project_name: string
          public_token: string
          published_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          id?: string
          pages?: NonNullable<Json>
          project_name?: string
          public_token?: string
          published_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          pages?: NonNullable<Json>
          project_name?: string
          public_token?: string
          published_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          account_source: string
          avatar_url: string | null
          business_name: string | null
          client_name: string | null
          created_at: string
          first_name: string | null
          id: string
          last_name: string | null
          payments_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_source?: string
          avatar_url?: string | null
          business_name?: string | null
          client_name?: string | null
          created_at?: string
          first_name?: string | null
          id: string
          last_name?: string | null
          payments_enabled?: boolean
          updated_at?: string
        }
        Update: {
          account_source?: string
          avatar_url?: string | null
          business_name?: string | null
          client_name?: string | null
          created_at?: string
          first_name?: string | null
          id?: string
          last_name?: string | null
          payments_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      project_milestones: {
        Row: {
          created_at: string
          description: string | null
          due_at: string | null
          id: string
          is_active: boolean
          project_id: string
          sort_order: number
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          due_at?: string | null
          id?: string
          is_active?: boolean
          project_id: string
          sort_order?: number
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          due_at?: string | null
          id?: string
          is_active?: boolean
          project_id?: string
          sort_order?: number
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_milestones_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_notes: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          id: string
          project_id: string
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          project_id: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          project_id?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_notes_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_references: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          is_approved: boolean
          kind: string
          project_id: string
          title: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          is_approved?: boolean
          kind?: string
          project_id: string
          title: string
          updated_at?: string
          url: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          is_approved?: boolean
          kind?: string
          project_id?: string
          title?: string
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_references_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_staff_assignments: {
        Row: {
          created_at: string
          id: string
          position: string | null
          project_id: string
          responsibilities: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          position?: string | null
          project_id: string
          responsibilities?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          position?: string | null
          project_id?: string
          responsibilities?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_staff_assignments_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          business_name: string | null
          client_name: string | null
          client_visible: boolean
          created_at: string
          created_by: string | null
          crm_account_id: string | null
          description: string | null
          end_date: string | null
          event_date: string | null
          id: string
          is_active: boolean
          name: string
          project_type: string
          published_at: string | null
          start_date: string | null
          status: string
          updated_at: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_name?: string | null
          client_name?: string | null
          client_visible?: boolean
          created_at?: string
          created_by?: string | null
          crm_account_id?: string | null
          description?: string | null
          end_date?: string | null
          event_date?: string | null
          id?: string
          is_active?: boolean
          name: string
          project_type?: string
          published_at?: string | null
          start_date?: string | null
          status?: string
          updated_at?: string
          workspace_id?: string | null
        }
        Update: {
          business_name?: string | null
          client_name?: string | null
          client_visible?: boolean
          created_at?: string
          created_by?: string | null
          crm_account_id?: string | null
          description?: string | null
          end_date?: string | null
          event_date?: string | null
          id?: string
          is_active?: boolean
          name?: string
          project_type?: string
          published_at?: string | null
          start_date?: string | null
          status?: string
          updated_at?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_crm_account_id_fkey"
            columns: ["crm_account_id"]
            isOneToOne: false
            referencedRelation: "crm_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_campaigns: {
        Row: {
          created_at: string
          created_by: string | null
          destination_click_count: number
          destination_label: string
          destination_url: string
          google_review_url: string
          id: string
          is_active: boolean
          name: string
          public_token: string
          review_click_count: number
          scan_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          destination_click_count?: number
          destination_label?: string
          destination_url: string
          google_review_url: string
          id?: string
          is_active?: boolean
          name: string
          public_token?: string
          review_click_count?: number
          scan_count?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          destination_click_count?: number
          destination_label?: string
          destination_url?: string
          google_review_url?: string
          id?: string
          is_active?: boolean
          name?: string
          public_token?: string
          review_click_count?: number
          scan_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      publish_attempts: {
        Row: {
          attempted_at: string
          ayrshare_post_id: string | null
          completed_at: string | null
          content_item_id: string
          created_at: string
          error_code: string | null
          error_message: string | null
          id: string
          idempotency_key: string
          platform: Database["public"]["Enums"]["social_platform"]
          post_url: string | null
          provider: string
          provider_post_id: string | null
          request_snapshot: NonNullable<Json>
          response_snapshot: NonNullable<Json>
          status: Database["public"]["Enums"]["publish_status"]
          unpublish_error: string | null
          unpublish_response: Json | null
          unpublished_at: string | null
          unpublished_by: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          ayrshare_post_id?: string | null
          completed_at?: string | null
          content_item_id: string
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          idempotency_key: string
          platform: Database["public"]["Enums"]["social_platform"]
          post_url?: string | null
          provider?: string
          provider_post_id?: string | null
          request_snapshot?: NonNullable<Json>
          response_snapshot?: NonNullable<Json>
          status?: Database["public"]["Enums"]["publish_status"]
          unpublish_error?: string | null
          unpublish_response?: Json | null
          unpublished_at?: string | null
          unpublished_by?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          attempted_at?: string
          ayrshare_post_id?: string | null
          completed_at?: string | null
          content_item_id?: string
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          idempotency_key?: string
          platform?: Database["public"]["Enums"]["social_platform"]
          post_url?: string | null
          provider?: string
          provider_post_id?: string | null
          request_snapshot?: NonNullable<Json>
          response_snapshot?: NonNullable<Json>
          status?: Database["public"]["Enums"]["publish_status"]
          unpublish_error?: string | null
          unpublish_response?: Json | null
          unpublished_at?: string | null
          unpublished_by?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "publish_attempts_content_item_id_fkey"
            columns: ["content_item_id"]
            isOneToOne: false
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "publish_attempts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      publishing_controls: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          paused: boolean
          reason: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          paused?: boolean
          reason?: string | null
          workspace_id?: string | null
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          paused?: boolean
          reason?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "publishing_controls_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      release_preferences: {
        Row: {
          auto_show_releases: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_show_releases?: boolean
          updated_at?: string
          user_id?: string
        }
        Update: {
          auto_show_releases?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      release_user_states: {
        Row: {
          acknowledged_at: string | null
          dismissed_at: string | null
          release_id: string
          updated_at: string
          user_id: string
          viewed_at: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          dismissed_at?: string | null
          release_id: string
          updated_at?: string
          user_id?: string
          viewed_at?: string
        }
        Update: {
          acknowledged_at?: string | null
          dismissed_at?: string | null
          release_id?: string
          updated_at?: string
          user_id?: string
          viewed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "release_user_states_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "product_releases"
            referencedColumns: ["id"]
          },
        ]
      }
      signwell_completion_jobs: {
        Row: {
          archive_completed_at: string | null
          attempts: number
          contract_id: string
          created_at: string
          email_completed_at: string | null
          last_error: string | null
          locked_at: string | null
          next_attempt_at: string
          provider_document_id: string
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archive_completed_at?: string | null
          attempts?: number
          contract_id: string
          created_at?: string
          email_completed_at?: string | null
          last_error?: string | null
          locked_at?: string | null
          next_attempt_at?: string
          provider_document_id: string
          state?: string
          updated_at?: string
        }
        Update: {
          archive_completed_at?: string | null
          attempts?: number
          contract_id?: string
          created_at?: string
          email_completed_at?: string | null
          last_error?: string | null
          locked_at?: string | null
          next_attempt_at?: string
          provider_document_id?: string
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "signwell_completion_jobs_contract_id_fkey"
            columns: ["contract_id"]
            isOneToOne: true
            referencedRelation: "client_contracts"
            referencedColumns: ["id"]
          },
        ]
      }
      social_connections: {
        Row: {
          avatar_url: string | null
          connected: boolean
          connection_state: string
          created_at: string
          display_name: string | null
          id: string
          last_synced_at: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          provider: string
          provider_account_id: string | null
          raw: NonNullable<Json>
          updated_at: string
          username: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          connected?: boolean
          connection_state?: string
          created_at?: string
          display_name?: string | null
          id?: string
          last_synced_at?: string | null
          platform: Database["public"]["Enums"]["social_platform"]
          provider?: string
          provider_account_id?: string | null
          raw?: NonNullable<Json>
          updated_at?: string
          username?: string | null
          workspace_id: string
        }
        Update: {
          avatar_url?: string | null
          connected?: boolean
          connection_state?: string
          created_at?: string
          display_name?: string | null
          id?: string
          last_synced_at?: string | null
          platform?: Database["public"]["Enums"]["social_platform"]
          provider?: string
          provider_account_id?: string | null
          raw?: NonNullable<Json>
          updated_at?: string
          username?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      social_intelligence_profiles: {
        Row: {
          analyzed_sources: string[]
          available_range_end: string | null
          available_range_start: string | null
          created_at: string
          id: string
          last_attempt_at: string | null
          last_success_at: string | null
          metadata: NonNullable<Json>
          provider: string
          record_count: number
          requested_range_end: string | null
          requested_range_start: string | null
          safe_error_code: string | null
          safe_error_message: string | null
          sync_state: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          analyzed_sources?: string[]
          available_range_end?: string | null
          available_range_start?: string | null
          created_at?: string
          id?: string
          last_attempt_at?: string | null
          last_success_at?: string | null
          metadata?: NonNullable<Json>
          provider?: string
          record_count?: number
          requested_range_end?: string | null
          requested_range_start?: string | null
          safe_error_code?: string | null
          safe_error_message?: string | null
          sync_state?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          analyzed_sources?: string[]
          available_range_end?: string | null
          available_range_start?: string | null
          created_at?: string
          id?: string
          last_attempt_at?: string | null
          last_success_at?: string | null
          metadata?: NonNullable<Json>
          provider?: string
          record_count?: number
          requested_range_end?: string | null
          requested_range_start?: string | null
          safe_error_code?: string | null
          safe_error_message?: string | null
          sync_state?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_intelligence_profiles_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      social_intelligence_snapshots: {
        Row: {
          availability: string
          calculation_version: string | null
          captured_at: string
          created_at: string
          evidence: NonNullable<Json>
          id: string
          metric_key: string
          profile_id: string
          provider: string
          range_end: string | null
          range_start: string | null
          record_count: number
          source_reference: string | null
          unit: string | null
          value: number | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          availability: string
          calculation_version?: string | null
          captured_at?: string
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          metric_key: string
          profile_id: string
          provider?: string
          range_end?: string | null
          range_start?: string | null
          record_count?: number
          source_reference?: string | null
          unit?: string | null
          value?: number | null
          workspace_id: string
        }
        Update: {
          availability?: string
          calculation_version?: string | null
          captured_at?: string
          created_at?: string
          evidence?: NonNullable<Json>
          id?: string
          metric_key?: string
          profile_id?: string
          provider?: string
          range_end?: string | null
          range_start?: string | null
          record_count?: number
          source_reference?: string | null
          unit?: string | null
          value?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_intelligence_snapshots_profile_id_workspace_id_fkey"
            columns: ["profile_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "social_intelligence_profiles"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "social_intelligence_snapshots_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      social_strategy_items: {
        Row: {
          created_at: string
          created_by: string | null
          details: string | null
          end_date: string | null
          id: string
          item_kind: string
          links: string[]
          media_asset_ids: string[]
          owner_id: string | null
          platforms: string[]
          priority: string
          related_content_item_id: string | null
          start_date: string
          status: string
          title: string
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          details?: string | null
          end_date?: string | null
          id?: string
          item_kind?: string
          links?: string[]
          media_asset_ids?: string[]
          owner_id?: string | null
          platforms?: string[]
          priority?: string
          related_content_item_id?: string | null
          start_date: string
          status?: string
          title: string
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          details?: string | null
          end_date?: string | null
          id?: string
          item_kind?: string
          links?: string[]
          media_asset_ids?: string[]
          owner_id?: string | null
          platforms?: string[]
          priority?: string
          related_content_item_id?: string | null
          start_date?: string
          status?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_strategy_items_related_content_item_id_fkey"
            columns: ["related_content_item_id"]
            isOneToOne: false
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_strategy_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      social_subscription_lifecycle: {
        Row: {
          archive_at: string | null
          archived_at: string | null
          disconnect_at: string | null
          disconnected_at: string | null
          inactive_since: string | null
          last_checked_at: string | null
          last_error: string | null
          reason: string | null
          state: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          archive_at?: string | null
          archived_at?: string | null
          disconnect_at?: string | null
          disconnected_at?: string | null
          inactive_since?: string | null
          last_checked_at?: string | null
          last_error?: string | null
          reason?: string | null
          state?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          archive_at?: string | null
          archived_at?: string | null
          disconnect_at?: string | null
          disconnected_at?: string | null
          inactive_since?: string | null
          last_checked_at?: string | null
          last_error?: string | null
          reason?: string | null
          state?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_subscription_lifecycle_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      transactional_email_log: {
        Row: {
          created_at: string
          error_message: string | null
          event_type: string
          id: string
          invite_id: string | null
          provider: string
          provider_message_id: string | null
          recipient_email: string
          status: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          event_type: string
          id?: string
          invite_id?: string | null
          provider?: string
          provider_message_id?: string | null
          recipient_email: string
          status: string
          workspace_id?: string | null
        }
        Update: {
          created_at?: string
          error_message?: string | null
          event_type?: string
          id?: string
          invite_id?: string | null
          provider?: string
          provider_message_id?: string | null
          recipient_email?: string
          status?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transactional_email_log_invite_id_fkey"
            columns: ["invite_id"]
            isOneToOne: false
            referencedRelation: "invites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactional_email_log_invite_id_fkey"
            columns: ["invite_id"]
            isOneToOne: false
            referencedRelation: "invites_admin"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactional_email_log_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      user_login_events: {
        Row: {
          auth_session_id: string | null
          device_category: string
          id: string
          occurred_at: string
          user_email: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_session_id?: string | null
          device_category: string
          id?: string
          occurred_at?: string
          user_email?: string
          user_id?: string
        }
        Update: {
          auth_session_id?: string | null
          device_category?: string
          id?: string
          occurred_at?: string
          user_email?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          staff_type: Database["public"]["Enums"]["staff_type"] | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          staff_type?: Database["public"]["Enums"]["staff_type"] | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          staff_type?: Database["public"]["Enums"]["staff_type"] | null
          user_id?: string
        }
        Relationships: []
      }
      vision_deck_events: {
        Row: {
          created_at: string
          deck_id: string
          event_type: string
          id: string
          safe_metadata: NonNullable<Json>
          session_id: string
          slide_key: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deck_id: string
          event_type: string
          id?: string
          safe_metadata?: NonNullable<Json>
          session_id: string
          slide_key?: string | null
        }
        Update: {
          created_at?: string
          deck_id?: string
          event_type?: string
          id?: string
          safe_metadata?: NonNullable<Json>
          session_id?: string
          slide_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vision_deck_events_deck_id_fkey"
            columns: ["deck_id"]
            isOneToOne: false
            referencedRelation: "vision_decks"
            referencedColumns: ["id"]
          },
        ]
      }
      vision_decks: {
        Row: {
          accent_color: string
          company_name: string
          content: NonNullable<Json>
          created_at: string
          created_by: string
          id: string
          prospect_email: string | null
          prospect_name: string | null
          published_at: string | null
          share_enabled: boolean
          share_token: string
          status: Database["public"]["Enums"]["vision_deck_status"]
          title: string
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string
          company_name: string
          content?: NonNullable<Json>
          created_at?: string
          created_by: string
          id?: string
          prospect_email?: string | null
          prospect_name?: string | null
          published_at?: string | null
          share_enabled?: boolean
          share_token?: string
          status?: Database["public"]["Enums"]["vision_deck_status"]
          title: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          accent_color?: string
          company_name?: string
          content?: NonNullable<Json>
          created_at?: string
          created_by?: string
          id?: string
          prospect_email?: string | null
          prospect_name?: string | null
          published_at?: string | null
          share_enabled?: boolean
          share_token?: string
          status?: Database["public"]["Enums"]["vision_deck_status"]
          title?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: []
      }
      waveos_complimentary_code_attempts: {
        Row: {
          attempted_at: string
          id: number
          succeeded: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          id?: never
          succeeded?: boolean
          user_id: string
        }
        Update: {
          attempted_at?: string
          id?: never
          succeeded?: boolean
          user_id?: string
        }
        Relationships: []
      }
      waveos_complimentary_codes: {
        Row: {
          access_ends_at: string | null
          code_hash: string
          code_hint: string
          created_at: string
          created_by: string
          eligible_email: string | null
          eligible_email_domain: string | null
          expires_at: string | null
          id: string
          is_active: boolean
          label: string
          max_redemptions: number
          plan: string
          redemption_count: number
          starts_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_ends_at?: string | null
          code_hash: string
          code_hint: string
          created_at?: string
          created_by: string
          eligible_email?: string | null
          eligible_email_domain?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          label: string
          max_redemptions?: number
          plan: string
          redemption_count?: number
          starts_at?: string
          updated_at?: string
        }
        Update: {
          access_ends_at?: string | null
          code_hash?: string
          code_hint?: string
          created_at?: string
          created_by?: string
          eligible_email?: string | null
          eligible_email_domain?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          label?: string
          max_redemptions?: number
          plan?: string
          redemption_count?: number
          starts_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      waveos_complimentary_grants: {
        Row: {
          access_ends_at: string | null
          code_id: string
          granted_at: string
          id: string
          plan: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          status: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          access_ends_at?: string | null
          code_id: string
          granted_at?: string
          id?: string
          plan: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          access_ends_at?: string | null
          code_id?: string
          granted_at?: string
          id?: string
          plan?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "waveos_complimentary_grants_code_id_fkey"
            columns: ["code_id"]
            isOneToOne: false
            referencedRelation: "waveos_complimentary_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waveos_complimentary_grants_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          content_item_id: string | null
          created_at: string
          event_type: string | null
          external_id: string | null
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          source: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          content_item_id?: string | null
          created_at?: string
          event_type?: string | null
          external_id?: string | null
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          source: string
          workspace_id?: string | null
        }
        Update: {
          content_item_id?: string | null
          created_at?: string
          event_type?: string | null
          external_id?: string | null
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          source?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "webhook_events_content_item_id_fkey"
            columns: ["content_item_id"]
            isOneToOne: false
            referencedRelation: "content_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_drafts: {
        Row: {
          created_at: string
          entity_id: string | null
          id: string
          payload: NonNullable<Json>
          updated_at: string
          user_id: string
          workflow_key: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity_id?: string | null
          id?: string
          payload?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          workflow_key: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          entity_id?: string | null
          id?: string
          payload?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          workflow_key?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_drafts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_branding: {
        Row: {
          accent_color: string
          created_at: string
          logo_path: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string
          created_at?: string
          logo_path?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          accent_color?: string
          created_at?: string
          logo_path?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_branding_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_frameio_sources: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          created_at: string
          frameio_account_id: string | null
          frameio_project_id: string | null
          frameio_share_id: string | null
          label: string
          share_url: string
          sync_error: string | null
          sync_status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          created_at?: string
          frameio_account_id?: string | null
          frameio_project_id?: string | null
          frameio_share_id?: string | null
          label?: string
          share_url: string
          sync_error?: string | null
          sync_status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          created_at?: string
          frameio_account_id?: string | null
          frameio_project_id?: string | null
          frameio_share_id?: string | null
          label?: string
          share_url?: string
          sync_error?: string | null
          sync_status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_frameio_sources_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_internal_notes: {
        Row: {
          notes: string
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          notes?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          notes?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_internal_notes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["workspace_member_role"]
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["workspace_member_role"]
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["workspace_member_role"]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_social_subscription_invoices: {
        Row: {
          amount_due_cents: number
          amount_paid_cents: number
          billing_period_end: string | null
          billing_period_start: string | null
          created_at: string
          currency: string
          hosted_invoice_url: string | null
          id: string
          invoice_number: string | null
          invoice_pdf_url: string | null
          status: string
          stripe_created_at: string | null
          stripe_invoice_id: string
          stripe_subscription_id: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          amount_due_cents?: number
          amount_paid_cents?: number
          billing_period_end?: string | null
          billing_period_start?: string | null
          created_at?: string
          currency?: string
          hosted_invoice_url?: string | null
          id?: string
          invoice_number?: string | null
          invoice_pdf_url?: string | null
          status: string
          stripe_created_at?: string | null
          stripe_invoice_id: string
          stripe_subscription_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          amount_due_cents?: number
          amount_paid_cents?: number
          billing_period_end?: string | null
          billing_period_start?: string | null
          created_at?: string
          currency?: string
          hosted_invoice_url?: string | null
          id?: string
          invoice_number?: string | null
          invoice_pdf_url?: string | null
          status?: string
          stripe_created_at?: string | null
          stripe_invoice_id?: string
          stripe_subscription_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_social_subscription_invoices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_social_subscriptions: {
        Row: {
          account_limit: number
          billing_interval: string | null
          cancel_at_period_end: boolean
          complimentary_access_ends_at: string | null
          complimentary_grant_id: string | null
          created_at: string
          current_period_end: string | null
          entitlement_source: string
          internal_test_access: boolean
          last_payment_failed_at: string | null
          payment_failure_count: number
          plan: string
          service_locked_at: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          trial_ends_at: string | null
          trial_started_at: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          account_limit: number
          billing_interval?: string | null
          cancel_at_period_end?: boolean
          complimentary_access_ends_at?: string | null
          complimentary_grant_id?: string | null
          created_at?: string
          current_period_end?: string | null
          entitlement_source?: string
          internal_test_access?: boolean
          last_payment_failed_at?: string | null
          payment_failure_count?: number
          plan: string
          service_locked_at?: string | null
          status: string
          stripe_checkout_session_id?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          trial_ends_at?: string | null
          trial_started_at?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          account_limit?: number
          billing_interval?: string | null
          cancel_at_period_end?: boolean
          complimentary_access_ends_at?: string | null
          complimentary_grant_id?: string | null
          created_at?: string
          current_period_end?: string | null
          entitlement_source?: string
          internal_test_access?: boolean
          last_payment_failed_at?: string | null
          payment_failure_count?: number
          plan?: string
          service_locked_at?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          trial_ends_at?: string | null
          trial_started_at?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_social_subscriptions_complimentary_grant_id_fkey"
            columns: ["complimentary_grant_id"]
            isOneToOne: false
            referencedRelation: "waveos_complimentary_grants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_social_subscriptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          access_expires_at: string | null
          access_starts_at: string | null
          access_tier: Database["public"]["Enums"]["client_access_tier"]
          account_manager_id: string | null
          account_status: Database["public"]["Enums"]["account_status"]
          activated_at: string | null
          agreement_term: Database["public"]["Enums"]["agreement_term"] | null
          approval_required: boolean
          business_name: string | null
          client_name: string | null
          created_at: string
          created_by: string | null
          crm_external_id: string | null
          crm_last_sync_at: string | null
          crm_sync_status: Database["public"]["Enums"]["crm_sync_status"]
          data_source: string
          feature_overrides: NonNullable<Json>
          id: string
          industry: string | null
          invited_at: string | null
          is_archived: boolean
          is_demo: boolean
          last_activity_at: string | null
          name: string
          require_fresh_social_login: boolean
          service_area: string | null
          service_tier: string | null
          slug: string
          status: Database["public"]["Enums"]["workspace_status"]
          timezone: string
          updated_at: string
          website: string | null
          wedding_city: string | null
          wedding_date: string | null
          wedding_display_name: string | null
          wedding_location: string | null
          wedding_meeting_at: string | null
          wedding_scheduling_url: string | null
          wedding_stage: string | null
          wedding_state: string | null
          wedding_theme: string
          wedding_venue: string | null
          wedding_welcome_message: string | null
        }
        ComputedFields: never
        Insert: {
          access_expires_at?: string | null
          access_starts_at?: string | null
          access_tier?: Database["public"]["Enums"]["client_access_tier"]
          account_manager_id?: string | null
          account_status?: Database["public"]["Enums"]["account_status"]
          activated_at?: string | null
          agreement_term?: Database["public"]["Enums"]["agreement_term"] | null
          approval_required?: boolean
          business_name?: string | null
          client_name?: string | null
          created_at?: string
          created_by?: string | null
          crm_external_id?: string | null
          crm_last_sync_at?: string | null
          crm_sync_status?: Database["public"]["Enums"]["crm_sync_status"]
          data_source?: string
          feature_overrides?: NonNullable<Json>
          id?: string
          industry?: string | null
          invited_at?: string | null
          is_archived?: boolean
          is_demo?: boolean
          last_activity_at?: string | null
          name: string
          require_fresh_social_login?: boolean
          service_area?: string | null
          service_tier?: string | null
          slug: string
          status?: Database["public"]["Enums"]["workspace_status"]
          timezone?: string
          updated_at?: string
          website?: string | null
          wedding_city?: string | null
          wedding_date?: string | null
          wedding_display_name?: string | null
          wedding_location?: string | null
          wedding_meeting_at?: string | null
          wedding_scheduling_url?: string | null
          wedding_stage?: string | null
          wedding_state?: string | null
          wedding_theme?: string
          wedding_venue?: string | null
          wedding_welcome_message?: string | null
        }
        Update: {
          access_expires_at?: string | null
          access_starts_at?: string | null
          access_tier?: Database["public"]["Enums"]["client_access_tier"]
          account_manager_id?: string | null
          account_status?: Database["public"]["Enums"]["account_status"]
          activated_at?: string | null
          agreement_term?: Database["public"]["Enums"]["agreement_term"] | null
          approval_required?: boolean
          business_name?: string | null
          client_name?: string | null
          created_at?: string
          created_by?: string | null
          crm_external_id?: string | null
          crm_last_sync_at?: string | null
          crm_sync_status?: Database["public"]["Enums"]["crm_sync_status"]
          data_source?: string
          feature_overrides?: NonNullable<Json>
          id?: string
          industry?: string | null
          invited_at?: string | null
          is_archived?: boolean
          is_demo?: boolean
          last_activity_at?: string | null
          name?: string
          require_fresh_social_login?: boolean
          service_area?: string | null
          service_tier?: string | null
          slug?: string
          status?: Database["public"]["Enums"]["workspace_status"]
          timezone?: string
          updated_at?: string
          website?: string | null
          wedding_city?: string | null
          wedding_date?: string | null
          wedding_display_name?: string | null
          wedding_location?: string | null
          wedding_meeting_at?: string | null
          wedding_scheduling_url?: string | null
          wedding_stage?: string | null
          wedding_state?: string | null
          wedding_theme?: string
          wedding_venue?: string | null
          wedding_welcome_message?: string | null
        }
        Relationships: []
      }
      zernio_profiles: {
        Row: {
          created_at: string
          id: string
          last_error: string | null
          last_synced_at: string | null
          profile_id: string
          profile_name: string
          updated_at: string
          verified_at: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          profile_id: string
          profile_name: string
          updated_at?: string
          verified_at?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_error?: string | null
          last_synced_at?: string | null
          profile_id?: string
          profile_name?: string
          updated_at?: string
          verified_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "zernio_profiles_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      zernio_workspace_subprofiles: {
        Row: {
          created_at: string
          id: string
          platform: Database["public"]["Enums"]["social_platform"]
          profile_id: string
          profile_name: string
          slot: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          platform: Database["public"]["Enums"]["social_platform"]
          profile_id: string
          profile_name: string
          slot: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          platform?: Database["public"]["Enums"]["social_platform"]
          profile_id?: string
          profile_name?: string
          slot?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "zernio_workspace_subprofiles_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      invites_admin: {
        Row: {
          accepted_at: string | null
          app_role: Database["public"]["Enums"]["app_role"] | null
          created_at: string | null
          email: string | null
          expires_at: string | null
          id: string | null
          invited_by: string | null
          last_sent_at: string | null
          resend_count: number | null
          revoked_at: string | null
          revoked_by: string | null
          staff_type: Database["public"]["Enums"]["staff_type"] | null
          status: Database["public"]["Enums"]["invite_status"] | null
          workspace_id: string | null
          workspace_role:
            | Database["public"]["Enums"]["workspace_member_role"]
            | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          app_role?: Database["public"]["Enums"]["app_role"] | null
          created_at?: string | null
          email?: string | null
          expires_at?: string | null
          id?: string | null
          invited_by?: string | null
          last_sent_at?: string | null
          resend_count?: number | null
          revoked_at?: string | null
          revoked_by?: string | null
          staff_type?: Database["public"]["Enums"]["staff_type"] | null
          status?: Database["public"]["Enums"]["invite_status"] | null
          workspace_id?: string | null
          workspace_role?:
            | Database["public"]["Enums"]["workspace_member_role"]
            | null
        }
        Update: {
          accepted_at?: string | null
          app_role?: Database["public"]["Enums"]["app_role"] | null
          created_at?: string | null
          email?: string | null
          expires_at?: string | null
          id?: string | null
          invited_by?: string | null
          last_sent_at?: string | null
          resend_count?: number | null
          revoked_at?: string | null
          revoked_by?: string | null
          staff_type?: Database["public"]["Enums"]["staff_type"] | null
          status?: Database["public"]["Enums"]["invite_status"] | null
          workspace_id?: string | null
          workspace_role?:
            | Database["public"]["Enums"]["workspace_member_role"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_invite: { Args: { _token: string }; Returns: string }
      activate_public_os_account: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      admin_account_health: {
        Args: { _user_id: string; _workspace_id?: string }
        Returns: Json
      }
      admin_set_client_invite_access: {
        Args: { _access: string; _invite_id: string }
        Returns: undefined
      }
      admin_set_client_member_name: {
        Args: {
          _first_name?: string
          _last_name?: string
          _user_id: string
          _workspace_id: string
        }
        Returns: undefined
      }
      admin_set_invite_person_name: {
        Args: { _first_name?: string; _invite_id: string; _last_name?: string }
        Returns: undefined
      }
      admin_set_os_account_payments: {
        Args: { _enabled: boolean; _user_id: string }
        Returns: undefined
      }
      admin_set_workspace_member_role: {
        Args: {
          _role: Database["public"]["Enums"]["workspace_member_role"]
          _user_id: string
          _workspace_id: string
        }
        Returns: undefined
      }
      admin_update_crm_identity: {
        Args: {
          _account_id: string
          _business_name: string
          _contact_id?: string
          _first_name?: string
          _last_name?: string
        }
        Returns: undefined
      }
      admin_update_staff_name: {
        Args: { _first_name: string; _last_name?: string; _target_user: string }
        Returns: undefined
      }
      admin_update_workspace_name: {
        Args: { _name: string; _workspace_id: string }
        Returns: undefined
      }
      assign_production_project: {
        Args: {
          _assigned_to?: string
          _client_snapshot?: Json
          _crm_account_id: string
          _location?: string
          _scheduled_at?: string
          _title: string
        }
        Returns: string
      }
      attach_outstanding_invoice_locks: {
        Args: { _delivery_id: string }
        Returns: number
      }
      can_access_workspace_feature: {
        Args: { _feature: string; _workspace_id: string }
        Returns: boolean
      }
      can_manage_workspace_feature: {
        Args: { _feature: string; _workspace_id: string }
        Returns: boolean
      }
      can_staff_manage_workspace: {
        Args: { _user_id: string; _workspace_id: string }
        Returns: boolean
      }
      claim_signwell_completion_jobs: {
        Args: { _limit?: number }
        Returns: {
          archive_completed_at: string | null
          attempts: number
          contract_id: string
          created_at: string
          email_completed_at: string | null
          last_error: string | null
          locked_at: string | null
          next_attempt_at: string
          provider_document_id: string
          state: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "signwell_completion_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_webhook_event: {
        Args: {
          _event_type: string
          _external_id: string
          _payload: Json
          _processed_at: string
          _source: string
        }
        Returns: boolean
      }
      client_can_view_financials: {
        Args: { _user_id: string; _workspace_id: string }
        Returns: boolean
      }
      create_brand_workspace: {
        Args: {
          _business_name?: string
          _industry?: string
          _name: string
          _primary_language?: string
          _service_area?: string
          _target_audience?: string
          _timezone?: string
          _website?: string
        }
        Returns: {
          id: string
          name: string
          slug: string
        }[]
      }
      create_client_service_request: {
        Args: {
          _description: string
          _preferred_at?: string
          _reference_url?: string
          _request_type: string
          _title: string
          _workspace_id: string
        }
        Returns: string
      }
      create_invite: {
        Args: {
          _app_role: Database["public"]["Enums"]["app_role"]
          _email: string
          _expires_days?: number
          _workspace_id: string
          _workspace_role: Database["public"]["Enums"]["workspace_member_role"]
        }
        Returns: {
          invite_id: string
          raw_token: string
        }[]
      }
      create_notification: {
        Args: {
          _body?: string
          _kind: Database["public"]["Enums"]["notification_kind"]
          _link?: string
          _title: string
          _user_id: string
          _workspace_id: string
        }
        Returns: string
      }
      create_os_trial_workspace:
        | {
            Args: {
              _business_name?: string
              _industry?: string
              _name: string
              _primary_language?: string
              _service_area?: string
              _target_audience?: string
              _timezone?: string
              _website?: string
            }
            Returns: {
              id: string
              name: string
              slug: string
            }[]
          }
        | {
            Args: {
              _business_name?: string
              _industry?: string
              _name: string
              _primary_language?: string
              _promo_code?: string
              _service_area?: string
              _target_audience?: string
              _timezone?: string
              _website?: string
            }
            Returns: {
              id: string
              name: string
              slug: string
            }[]
          }
      create_staff_invite:
        | {
            Args: { _email: string; _expires_days?: number }
            Returns: {
              invite_id: string
              raw_token: string
            }[]
          }
        | {
            Args: {
              _email: string
              _expires_days?: number
              _staff_type: Database["public"]["Enums"]["staff_type"]
            }
            Returns: {
              invite_id: string
              raw_token: string
            }[]
          }
      crm_convert_lead_to_client: {
        Args: {
          _access_tier?: Database["public"]["Enums"]["client_access_tier"]
          _account_id: string
          _agreement_term?: Database["public"]["Enums"]["agreement_term"]
          _timezone?: string
        }
        Returns: {
          workspace_id: string
          workspace_name: string
          workspace_slug: string
        }[]
      }
      crm_delete_lead: { Args: { _account_id: string }; Returns: string }
      crm_find_duplicates: {
        Args: { _business_name: string; _email: string; _phone: string }
        Returns: {
          account_id: string
          business_name: string
          match_reason: string
        }[]
      }
      crm_import_bloom_leads: { Args: { _leads: Json }; Returns: Json }
      crm_link_lead_to_workspace: {
        Args: { _account_id: string; _workspace_id: string }
        Returns: string
      }
      crm_log_communication: {
        Args: {
          _account_id: string
          _activity_type: string
          _assigned_to?: string
          _next_action?: string
          _next_due_at?: string
          _occurred_at?: string
          _summary: string
        }
        Returns: string
      }
      decide_content_approval: {
        Args: {
          _content_id: string
          _decision: Database["public"]["Enums"]["approval_decision"]
          _note?: string
        }
        Returns: Database["public"]["Enums"]["content_status"]
      }
      delete_client_workspace: {
        Args: { _confirmation: string; _workspace_id: string }
        Returns: string
      }
      delete_empty_client_workspace: {
        Args: { _confirmation: string; _workspace_id: string }
        Returns: string
      }
      deliverables_unlocked: {
        Args: {
          _delivery_id?: string
          _project_id?: string
          _workspace_id: string
        }
        Returns: boolean
      }
      delivery_access_unlocked: {
        Args: { _delivery_id: string }
        Returns: boolean
      }
      delivery_payment_blocked: {
        Args: {
          _available_since: string
          _delivery_id: string
          _workspace_id: string
        }
        Returns: boolean
      }
      ensure_production_checklist: {
        Args: { _project_id: string }
        Returns: number
      }
      expire_os_promo_trials: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      frameio_delivery_access_unlocked: {
        Args: { _workspace_id: string }
        Returns: boolean
      }
      get_access_audit_users: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_source: string
          email: string
          email_confirmed_at: string
          last_sign_in_at: string
          user_id: string
        }[]
      }
      get_client_invite_overview: {
        Args: { _workspace_id: string }
        Returns: {
          account_state: string
          created_at: string
          email: string
          expires_at: string
          first_name: string
          invite_id: string
          last_name: string
          resend_count: number
          status: Database["public"]["Enums"]["invite_status"]
          workspace_role: Database["public"]["Enums"]["workspace_member_role"]
        }[]
      }
      get_client_member_directory: {
        Args: { _workspace_id: string }
        Returns: {
          email: string
          first_name: string
          last_name: string
          user_id: string
          workspace_role: Database["public"]["Enums"]["workspace_member_role"]
        }[]
      }
      get_invite_public: {
        Args: { _token: string }
        Returns: {
          email: string
          expires_at: string
          status: Database["public"]["Enums"]["invite_status"]
          workspace_id: string
          workspace_name: string
          workspace_role: Database["public"]["Enums"]["workspace_member_role"]
        }[]
      }
      get_public_promo_campaign: {
        Args: { _token: string }
        Returns: {
          destination_label: string
          destination_url: string
          google_review_url: string
          name: string
        }[]
      }
      get_public_vision_board: {
        Args: { _public_token: string }
        Returns: {
          pages: Json
          project_name: string
          published_at: string
        }[]
      }
      get_public_vision_deck: {
        Args: { _share_token: string }
        Returns: {
          accent_color: string
          company_name: string
          content: Json
          id: string
          prospect_name: string
          published_at: string
          title: string
        }[]
      }
      get_staff_directory: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          email: string
          first_name: string
          last_name: string
          role: Database["public"]["Enums"]["app_role"]
          staff_type: Database["public"]["Enums"]["staff_type"]
          user_id: string
        }[]
      }
      get_staff_forward_directory: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          first_name: string
          last_name: string
          role: Database["public"]["Enums"]["app_role"]
          staff_type: string
          user_id: string
        }[]
      }
      grant_staff_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _target_user: string
        }
        Returns: undefined
      }
      has_feature: {
        Args: { _feature: string; _workspace_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      invoice_line_items_total: { Args: { _items: Json }; Returns: number }
      is_dream_wave_staff: { Args: { _user_id: string }; Returns: boolean }
      is_project_client: {
        Args: { _project_id: string; _user_id: string }
        Returns: boolean
      }
      is_project_staff: {
        Args: { _project_id: string; _user_id: string }
        Returns: boolean
      }
      is_workspace_member: {
        Args: { _user_id: string; _workspace_id: string }
        Returns: boolean
      }
      list_client_deliveries: {
        Args: { _as_client?: boolean; _workspace_id: string }
        Returns: {
          delivered_at: string
          description: string
          has_link: boolean
          id: string
          is_pinned: boolean
          kind: Database["public"]["Enums"]["delivery_kind"]
          link_host: string
          locked: boolean
          title: string
          updated_at: string
          workspace_id: string
        }[]
      }
      log_activity: {
        Args: {
          _action: string
          _entity_id?: string
          _entity_type?: string
          _metadata?: Json
          _workspace_id: string
        }
        Returns: undefined
      }
      next_invoice_number: { Args: { _workspace_id: string }; Returns: string }
      next_service_invoice_number: {
        Args: { _workspace_id: string }
        Returns: string
      }
      notify_delivery_revisions_updated: {
        Args: { _delivery_id: string }
        Returns: number
      }
      open_client_delivery: {
        Args: { _as_client?: boolean; _delivery_id: string }
        Returns: {
          status: string
          url: string
        }[]
      }
      outlook_complete_connection: {
        Args: {
          _access_token_encrypted: string
          _email: string
          _microsoft_user_id: string
          _refresh_token_encrypted: string
          _scopes: string
          _state: string
          _token_expires_at: string
        }
        Returns: undefined
      }
      outlook_read_oauth_state: {
        Args: { _state: string }
        Returns: {
          code_verifier: string
          user_id: string
        }[]
      }
      phase4_add_checklist_item: {
        Args: {
          _checklist_type?: string
          _description?: string
          _due_at?: string
          _title: string
          _workspace_id: string
        }
        Returns: string
      }
      phase4_add_standard_onboarding: {
        Args: { _workspace_id: string }
        Returns: number
      }
      phase4_create_request: {
        Args: {
          _description?: string
          _due_at?: string
          _request_type?: string
          _title: string
          _workspace_id: string
        }
        Returns: string
      }
      phase4_refresh_deadline_notifications: {
        Args: { _workspace_id: string }
        Returns: number
      }
      phase4_respond_to_request: {
        Args: {
          _decision: Database["public"]["Enums"]["approval_decision"]
          _request_id: string
          _response_note?: string
        }
        Returns: undefined
      }
      phase4_save_contact_preferences: {
        Args: {
          _best_time?: string
          _contact_email?: string
          _contact_phone?: string
          _preferred_method: string
          _workspace_id: string
        }
        Returns: undefined
      }
      phase4_set_checklist_status: {
        Args: { _item_id: string; _status: string }
        Returns: undefined
      }
      provision_os_trial_workspace: {
        Args: {
          _promo_code?: string
          _user_id: string
          _workspace_name?: string
        }
        Returns: string
      }
      record_autopay_payment: {
        Args: {
          _amount_cents: number
          _currency: string
          _invoice_id: string
          _next_charge_at?: string
          _occurred_at: string
          _payment_id: string
          _schedule_id: string
        }
        Returns: {
          applied: boolean
          balance_cents: number
          invoice_currency: string
          invoice_number: string
          invoice_workspace_id: string
          total_paid_cents: number
        }[]
      }
      record_promo_event: {
        Args: { _event: string; _token: string }
        Returns: undefined
      }
      record_vision_deck_event: {
        Args: {
          _event_type: string
          _session_id: string
          _share_token: string
          _slide_key?: string
        }
        Returns: boolean
      }
      redeem_waveos_complimentary_code: {
        Args: { _code: string; _workspace_id: string }
        Returns: Json
      }
      resend_invite: {
        Args: { _extend_days?: number; _invite_id: string }
        Returns: {
          raw_token: string
        }[]
      }
      revoke_invite: { Args: { _invite_id: string }; Returns: undefined }
      revoke_staff_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _target_user: string
        }
        Returns: undefined
      }
      revoke_waveos_complimentary_grant: {
        Args: { _actor_user_id: string; _grant_id: string; _reason?: string }
        Returns: boolean
      }
      set_staff_position: {
        Args: { _position: string; _target_user: string }
        Returns: undefined
      }
      set_staff_type: {
        Args: {
          _staff_type: Database["public"]["Enums"]["staff_type"]
          _target_user: string
        }
        Returns: undefined
      }
      set_workspace_automatic_content_approval: {
        Args: { _enabled: boolean; _workspace_id: string }
        Returns: boolean
      }
      social_account_limit: { Args: { _workspace_id: string }; Returns: number }
      social_subscription_is_active: {
        Args: { _workspace_id: string }
        Returns: boolean
      }
      staff_release_content: {
        Args: {
          _content_id: string
          _release_mode: string
          _requested_action: string
          _scheduled_at?: string
        }
        Returns: Database["public"]["Enums"]["content_status"]
      }
      start_workspace_social_trial: {
        Args: { _workspace_id: string }
        Returns: {
          account_limit: number
          billing_interval: string | null
          cancel_at_period_end: boolean
          complimentary_access_ends_at: string | null
          complimentary_grant_id: string | null
          created_at: string
          current_period_end: string | null
          entitlement_source: string
          internal_test_access: boolean
          last_payment_failed_at: string | null
          payment_failure_count: number
          plan: string
          service_locked_at: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          trial_ends_at: string | null
          trial_started_at: string | null
          updated_at: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "workspace_social_subscriptions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      submit_content_for_approval: {
        Args: {
          _content_id: string
          _requested_action: string
          _scheduled_at?: string
        }
        Returns: Database["public"]["Enums"]["content_status"]
      }
      text_has_blocked_language: { Args: { _text: string }; Returns: boolean }
      validate_os_promo_code: {
        Args: { _code: string }
        Returns: {
          bonus_trial_days: number
          color_theme: string
          name: string
        }[]
      }
      waveos_foundation_feature_allowed: {
        Args: { _feature: string; _workspace_id: string }
        Returns: boolean
      }
      workspace_media_storage_usage: {
        Args: { _workspace_id: string }
        Returns: {
          limit_bytes: number
          remaining_bytes: number
          used_bytes: number
        }[]
      }
      workspace_role: {
        Args: { _user_id: string; _workspace_id: string }
        Returns: Database["public"]["Enums"]["workspace_member_role"]
      }
    }
    Enums: {
      account_status:
        | "pending"
        | "active"
        | "suspended"
        | "expired"
        | "archived"
      agreement_term: "one_time" | "90_day" | "6_month" | "12_month"
      app_role:
        | "dream_wave_owner"
        | "dream_wave_team"
        | "client_owner"
        | "client_approver"
        | "client_viewer"
      approval_decision:
        | "pending"
        | "approved"
        | "changes_requested"
        | "rejected"
      client_access_tier:
        | "project_client"
        | "growth_90"
        | "retainer_full"
        | "social_management"
        | "wedding_client"
      content_status:
        | "draft"
        | "in_review"
        | "changes_requested"
        | "approved"
        | "scheduled"
        | "publishing"
        | "published"
        | "failed"
        | "archived"
      crm_pipeline_stage:
        | "new_lead"
        | "contacted"
        | "discovery_scheduled"
        | "qualified"
        | "proposal_sent"
        | "negotiating"
        | "won"
        | "lost"
        | "archived"
      crm_priority: "low" | "normal" | "high" | "urgent"
      crm_sync_status: "not_connected" | "pending" | "synced" | "failed"
      crm_task_status: "open" | "in_progress" | "completed" | "cancelled"
      delivery_kind:
        | "photos"
        | "videos"
        | "reels"
        | "graphics"
        | "documents"
        | "link"
        | "other"
      invite_status: "pending" | "accepted" | "expired" | "revoked"
      invoice_status:
        | "draft"
        | "sent"
        | "paid"
        | "overdue"
        | "void"
        | "deposit"
        | "unpaid"
      media_publishing_status:
        | "none"
        | "preparing"
        | "ready"
        | "expired"
        | "failed"
      notification_kind:
        | "invite_accepted"
        | "content_submitted"
        | "content_approved"
        | "content_changes_requested"
        | "content_rejected"
        | "content_published"
        | "content_failed"
        | "comment_added"
        | "account_connected"
        | "account_disconnected"
        | "generic"
      publish_status:
        | "queued"
        | "sending"
        | "success"
        | "partial"
        | "failed"
        | "skipped"
      social_platform:
        | "instagram"
        | "facebook"
        | "tiktok"
        | "youtube"
        | "linkedin"
        | "x"
        | "pinterest"
        | "threads"
        | "bluesky"
        | "gmb"
        | "snapchat"
      staff_type: "sales" | "media_manager"
      vision_deck_status: "draft" | "ready" | "archived"
      workspace_member_role:
        | "owner"
        | "approver"
        | "viewer"
        | "admin"
        | "editor"
      workspace_status: "onboarding" | "active" | "paused" | "archived"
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
      account_status: ["pending", "active", "suspended", "expired", "archived"],
      agreement_term: ["one_time", "90_day", "6_month", "12_month"],
      app_role: [
        "dream_wave_owner",
        "dream_wave_team",
        "client_owner",
        "client_approver",
        "client_viewer",
      ],
      approval_decision: [
        "pending",
        "approved",
        "changes_requested",
        "rejected",
      ],
      client_access_tier: [
        "project_client",
        "growth_90",
        "retainer_full",
        "social_management",
        "wedding_client",
      ],
      content_status: [
        "draft",
        "in_review",
        "changes_requested",
        "approved",
        "scheduled",
        "publishing",
        "published",
        "failed",
        "archived",
      ],
      crm_pipeline_stage: [
        "new_lead",
        "contacted",
        "discovery_scheduled",
        "qualified",
        "proposal_sent",
        "negotiating",
        "won",
        "lost",
        "archived",
      ],
      crm_priority: ["low", "normal", "high", "urgent"],
      crm_sync_status: ["not_connected", "pending", "synced", "failed"],
      crm_task_status: ["open", "in_progress", "completed", "cancelled"],
      delivery_kind: [
        "photos",
        "videos",
        "reels",
        "graphics",
        "documents",
        "link",
        "other",
      ],
      invite_status: ["pending", "accepted", "expired", "revoked"],
      invoice_status: [
        "draft",
        "sent",
        "paid",
        "overdue",
        "void",
        "deposit",
        "unpaid",
      ],
      media_publishing_status: [
        "none",
        "preparing",
        "ready",
        "expired",
        "failed",
      ],
      notification_kind: [
        "invite_accepted",
        "content_submitted",
        "content_approved",
        "content_changes_requested",
        "content_rejected",
        "content_published",
        "content_failed",
        "comment_added",
        "account_connected",
        "account_disconnected",
        "generic",
      ],
      publish_status: [
        "queued",
        "sending",
        "success",
        "partial",
        "failed",
        "skipped",
      ],
      social_platform: [
        "instagram",
        "facebook",
        "tiktok",
        "youtube",
        "linkedin",
        "x",
        "pinterest",
        "threads",
        "bluesky",
        "gmb",
        "snapchat",
      ],
      staff_type: ["sales", "media_manager"],
      vision_deck_status: ["draft", "ready", "archived"],
      workspace_member_role: ["owner", "approver", "viewer", "admin", "editor"],
      workspace_status: ["onboarding", "active", "paused", "archived"],
    },
  },
} as const
