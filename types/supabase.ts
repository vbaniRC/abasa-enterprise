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
      attendance: {
        Row: {
          coach_id: string
          created_at: string
          date: string
          id: string
          member_id: number
          schedule_id: string
          status: string
        }
        Insert: {
          coach_id: string
          created_at?: string
          date?: string
          id?: string
          member_id: number
          schedule_id: string
          status: string
        }
        Update: {
          coach_id?: string
          created_at?: string
          date?: string
          id?: string
          member_id?: number
          schedule_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "coaches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedule"
            referencedColumns: ["id"]
          },
        ]
      }
      club: {
        Row: {
          adresa_sjedista: string | null
          banka: string | null
          category: string | null
          city: string | null
          club_type: string | null
          country: string | null
          created_at: string | null
          iban: string | null
          id: string
          logo_url: string | null
          mbs: string | null
          membership_type: string | null
          name: string
          oib: string | null
          pecat_url: string | null
          potpis_predsjednika_url: string | null
          potpis_tajnika_url: string | null
          rental_type: string | null
          sluzbeni_email: string | null
          sluzbeni_telefon: string | null
        }
        Insert: {
          adresa_sjedista?: string | null
          banka?: string | null
          category?: string | null
          city?: string | null
          club_type?: string | null
          country?: string | null
          created_at?: string | null
          iban?: string | null
          id?: string
          logo_url?: string | null
          mbs?: string | null
          membership_type?: string | null
          name: string
          oib?: string | null
          pecat_url?: string | null
          potpis_predsjednika_url?: string | null
          potpis_tajnika_url?: string | null
          rental_type?: string | null
          sluzbeni_email?: string | null
          sluzbeni_telefon?: string | null
        }
        Update: {
          adresa_sjedista?: string | null
          banka?: string | null
          category?: string | null
          city?: string | null
          club_type?: string | null
          country?: string | null
          created_at?: string | null
          iban?: string | null
          id?: string
          logo_url?: string | null
          mbs?: string | null
          membership_type?: string | null
          name?: string
          oib?: string | null
          pecat_url?: string | null
          potpis_predsjednika_url?: string | null
          potpis_tajnika_url?: string | null
          rental_type?: string | null
          sluzbeni_email?: string | null
          sluzbeni_telefon?: string | null
        }
        Relationships: []
      }
      coaches: {
        Row: {
          active: boolean
          cijena_po_satu: number | null
          club_id: string
          created_at: string | null
          email: string
          first_name: string
          iban: string | null
          id: string
          last_name: string
          oib: string | null
          phone: string | null
          profile_id: string | null
          member_id: number | null
          photo_path: string | null
        }
        Insert: {
          active?: boolean
          cijena_po_satu?: number | null
          club_id: string
          created_at?: string | null
          email: string
          first_name: string
          iban?: string | null
          id?: string
          last_name: string
          oib?: string | null
          phone?: string | null
          profile_id?: string | null
          member_id?: number | null
          photo_path?: string | null
        }
        Update: {
          active?: boolean
          cijena_po_satu?: number | null
          club_id?: string
          created_at?: string | null
          email?: string
          first_name?: string
          iban?: string | null
          id?: string
          last_name?: string
          oib?: string | null
          phone?: string | null
          profile_id?: string | null
          member_id?: number | null
          photo_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coaches_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaches_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaches_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      training_session_coaches: {
        Row: {
          id: string
          session_id: string
          profile_id: string | null
          club_id: string
          assigned_by_profile_id: string | null
          assigned_at: string
          revoked_at: string | null
        }
        Insert: {
          id?: string
          session_id: string
          profile_id?: string | null
          club_id: string
          assigned_by_profile_id?: string | null
          assigned_at?: string
          revoked_at?: string | null
        }
        Update: {
          id?: string
          session_id?: string
          profile_id?: string | null
          club_id?: string
          assigned_by_profile_id?: string | null
          assigned_at?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_session_coaches_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "training_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_session_coaches_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_session_coaches_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
        ]
      }
      coaches_locations: {
        Row: {
          coach_id: string
          created_at: string | null
          location_id: string
        }
        Insert: {
          coach_id: string
          created_at?: string | null
          location_id: string
        }
        Update: {
          coach_id?: string
          created_at?: string | null
          location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaches_locations_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "coaches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaches_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      competitions: {
        Row: {
          category: string | null
          club_id: string | null
          created_at: string | null
          description: string | null
          discipline: string | null
          documents_url: string | null
          end_date: string | null
          id: number
          location: string | null
          name: string
          organizer: string | null
          start_date: string | null
          status: string | null
          type: string | null
        }
        Insert: {
          category?: string | null
          club_id?: string | null
          created_at?: string | null
          description?: string | null
          discipline?: string | null
          documents_url?: string | null
          end_date?: string | null
          id?: never
          location?: string | null
          name: string
          organizer?: string | null
          start_date?: string | null
          status?: string | null
          type?: string | null
        }
        Update: {
          category?: string | null
          club_id?: string | null
          created_at?: string | null
          description?: string | null
          discipline?: string | null
          documents_url?: string | null
          end_date?: string | null
          id?: never
          location?: string | null
          name?: string
          organizer?: string | null
          start_date?: string | null
          status?: string | null
          type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competitions_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
        ]
      }
      email_verification_codes: {
        Row: {
          code: string
          created_at: string | null
          expires_at: string
          id: string
          user_id: string | null
        }
        Insert: {
          code: string
          created_at?: string | null
          expires_at: string
          id?: string
          user_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string | null
          expires_at?: string
          id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      groups: {
        Row: {
          age_group: string | null
          club_id: string
          created_at: string | null
          description: string | null
          id: string
          level: string | null
          max_age: number | null
          min_age: number | null
          name: string
          program_id: string
        }
        Insert: {
          age_group?: string | null
          club_id: string
          created_at?: string | null
          description?: string | null
          id?: string
          level?: string | null
          max_age?: number | null
          min_age?: number | null
          name: string
          program_id: string
        }
        Update: {
          age_group?: string | null
          club_id?: string
          created_at?: string | null
          description?: string | null
          id?: string
          level?: string | null
          max_age?: number | null
          min_age?: number | null
          name?: string
          program_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
        ]
      }
      groups_locations: {
        Row: {
          created_at: string | null
          group_id: string
          location_id: string
        }
        Insert: {
          created_at?: string | null
          group_id: string
          location_id: string
        }
        Update: {
          created_at?: string | null
          group_id?: string
          location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_locations_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      locations: {
        Row: {
          active: boolean
          address: string | null
          city: string | null
          club_id: string
          created_at: string | null
          description: string | null
          id: string
          name: string
          recommended_max_athletes: number | null
        }
        Insert: {
          active?: boolean
          address?: string | null
          city?: string | null
          club_id: string
          created_at?: string | null
          description?: string | null
          id?: string
          name: string
          recommended_max_athletes?: number | null
        }
        Update: {
          active?: boolean
          address?: string | null
          city?: string | null
          club_id?: string
          created_at?: string | null
          description?: string | null
          id?: string
          name?: string
          recommended_max_athletes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "locations_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
        ]
      }
      members: {
        Row: {
          active: boolean
          address: string | null
          club_id: string
          created_at: string | null
          date_of_birth: string | null
          email: string | null
          external_code: string | null
          first_name: string
          gender: string | null
          id: number
          last_name: string
          oib: string | null
          phone: string | null
          photo_path: string | null
        }
        Insert: {
          active?: boolean
          address?: string | null
          club_id: string
          created_at?: string | null
          date_of_birth?: string | null
          email?: string | null
          external_code?: string | null
          first_name: string
          gender?: string | null
          id?: never
          last_name: string
          oib?: string | null
          phone?: string | null
          photo_path?: string | null
        }
        Update: {
          active?: boolean
          address?: string | null
          club_id?: string
          created_at?: string | null
          date_of_birth?: string | null
          email?: string | null
          external_code?: string | null
          first_name?: string
          gender?: string | null
          id?: never
          last_name?: string
          oib?: string | null
          phone?: string | null
          photo_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "members_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
        ]
      }
      members_groups: {
        Row: {
          created_at: string | null
          group_id: string
          member_id: number
        }
        Insert: {
          created_at?: string | null
          group_id: string
          member_id: number
        }
        Update: {
          created_at?: string | null
          group_id?: string
          member_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "members_groups_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_groups_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      members_parents: {
        Row: {
          created_at: string | null
          member_id: number
          parent_id: number
          relation: string | null
        }
        Insert: {
          created_at?: string | null
          member_id: number
          parent_id: number
          relation?: string | null
        }
        Update: {
          created_at?: string | null
          member_id?: number
          parent_id?: number
          relation?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "members_parents_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_parents_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "parents"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          coach_id: string | null
          created_at: string
          group_id: string | null
          id: string
          member_id: number | null
          message: string
          sender_id: string | null
          title: string
        }
        Insert: {
          coach_id?: string | null
          created_at?: string
          group_id?: string | null
          id?: string
          member_id?: number | null
          message: string
          sender_id?: string | null
          title: string
        }
        Update: {
          coach_id?: string | null
          created_at?: string
          group_id?: string | null
          id?: string
          member_id?: number | null
          message?: string
          sender_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "coaches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_import_batches: {
        Row: {
          actor_profile_id: string | null
          club_id: string
          completed_at: string | null
          created_at: string
          created_parent_count: number
          id: string
          idempotency_key: string
          linked_count: number
          row_count: number
          skipped_count: number
          status: string
        }
        Insert: {
          actor_profile_id?: string | null
          club_id: string
          completed_at?: string | null
          created_at?: string
          created_parent_count?: number
          id?: string
          idempotency_key: string
          linked_count?: number
          row_count?: number
          skipped_count?: number
          status: string
        }
        Update: {
          actor_profile_id?: string | null
          club_id?: string
          completed_at?: string | null
          created_at?: string
          created_parent_count?: number
          id?: string
          idempotency_key?: string
          linked_count?: number
          row_count?: number
          skipped_count?: number
          status?: string
        }
        Relationships: []
      }
      parents: {
        Row: {
          club_id: string
          created_at: string | null
          email: string | null
          first_name: string
          id: number
          last_name: string
          phone: string | null
        }
        Insert: {
          club_id: string
          created_at?: string | null
          email?: string | null
          first_name: string
          id?: never
          last_name: string
          phone?: string | null
        }
        Update: {
          club_id?: string
          created_at?: string | null
          email?: string | null
          first_name?: string
          id?: never
          last_name?: string
          phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "parents_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          currency: string
          id: string
          member_id: number
          month: number
          note: string | null
          status: string
          year: number
        }
        Insert: {
          amount: number
          created_at?: string
          currency?: string
          id?: string
          member_id: number
          month: number
          note?: string | null
          status?: string
          year: number
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          member_id?: number
          month?: number
          note?: string | null
          status?: string
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "payments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          club_id: string | null
          created_at: string | null
          email: string | null
          full_name: string | null
          id: string
          is_owner: boolean | null
          role: string
          coach_access: boolean
        }
        Insert: {
          club_id?: string | null
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id: string
          is_owner?: boolean | null
          role?: string
          coach_access?: boolean
        }
        Update: {
          club_id?: string | null
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          is_owner?: boolean | null
          role?: string
          coach_access?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "profiles_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
        ]
      }
      programs: {
        Row: {
          club_id: string
          created_at: string | null
          description: string | null
          id: string
          name: string
        }
        Insert: {
          club_id: string
          created_at?: string | null
          description?: string | null
          id?: string
          name: string
        }
        Update: {
          club_id?: string
          created_at?: string | null
          description?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "programs_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule: {
        Row: {
          active: boolean
          club_id: string
          coach_id: string | null
          created_at: string | null
          end_time: string
          group_id: string
          id: string
          location_id: string
          notes: string | null
          start_time: string
          weekday: number
        }
        Insert: {
          active?: boolean
          club_id: string
          coach_id?: string | null
          created_at?: string | null
          end_time: string
          group_id: string
          id?: string
          location_id: string
          notes?: string | null
          start_time: string
          weekday: number
        }
        Update: {
          active?: boolean
          club_id?: string
          coach_id?: string | null
          created_at?: string | null
          end_time?: string
          group_id?: string
          id?: string
          location_id?: string
          notes?: string | null
          start_time?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "schedule_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "coaches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_acceptance: {
        Row: {
          coach_id: string
          created_at: string | null
          id: string
          reason: string | null
          responded_at: string | null
          schedule_id: string
          status: string
        }
        Insert: {
          coach_id: string
          created_at?: string | null
          id?: string
          reason?: string | null
          responded_at?: string | null
          schedule_id: string
          status?: string
        }
        Update: {
          coach_id?: string
          created_at?: string | null
          id?: string
          reason?: string | null
          responded_at?: string | null
          schedule_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_acceptance_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "coaches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "schedule_acceptance_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedule"
            referencedColumns: ["id"]
          },
        ]
      }
      training_session_members: {
        Row: {
          club_id: string
          created_at: string
          member_id: number
          session_id: string
        }
        Insert: {
          club_id: string
          created_at?: string
          member_id: number
          session_id: string
        }
        Update: {
          club_id?: string
          created_at?: string
          member_id?: number
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_session_members_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_session_members_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_session_members_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "training_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      training_session_attendance: {
        Row: {
          club_id: string
          member_id: number
          recorded_at: string
          recorded_by_profile_id: string | null
          session_id: string
          status: string
          updated_at: string
        }
        Insert: {
          club_id: string
          member_id: number
          recorded_at?: string
          recorded_by_profile_id?: string | null
          session_id: string
          status: string
          updated_at?: string
        }
        Update: {
          club_id?: string
          member_id?: number
          recorded_at?: string
          recorded_by_profile_id?: string | null
          session_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_session_attendance_club_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_session_attendance_recorded_by_fkey"
            columns: ["recorded_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_session_attendance_roster_club_fkey"
            columns: ["session_id", "member_id", "club_id"]
            isOneToOne: false
            referencedRelation: "training_session_members"
            referencedColumns: ["session_id", "member_id", "club_id"]
          },
        ]
      }
      training_sessions: {
        Row: {
          cancelled_at: string | null
          club_id: string
          created_at: string
          end_time: string
          group_id: string
          id: string
          location_id: string
          notes: string | null
          roster_prepared_at: string | null
          schedule_id: string | null
          session_date: string
          start_time: string
          status: string
          updated_at: string
        }
        Insert: {
          cancelled_at?: string | null
          club_id: string
          created_at?: string
          end_time: string
          group_id: string
          id?: string
          location_id: string
          notes?: string | null
          roster_prepared_at?: string | null
          schedule_id?: string | null
          session_date: string
          start_time: string
          status?: string
          updated_at?: string
        }
        Update: {
          cancelled_at?: string | null
          club_id?: string
          created_at?: string
          end_time?: string
          group_id?: string
          id?: string
          location_id?: string
          notes?: string | null
          roster_prepared_at?: string | null
          schedule_id?: string | null
          session_date?: string
          start_time?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_sessions_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "club"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_sessions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_sessions_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_sessions_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "schedule"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      create_club: { Args: { club_name: string }; Returns: string }
      create_parent_contact_and_link: {
        Args: {
          p_club_id: string
          p_member_id: number
          p_first_name: string
          p_last_name: string
          p_email: string | null
          p_phone: string | null
          p_relation: string
        }
        Returns: number
      }
      apply_parent_import_batch: {
        Args: {
          p_club_id: string
          p_idempotency_key: string
          p_actor_profile_id: string
          p_writes: Json
        }
        Returns: Json
      }
      prepare_training_session_roster: {
        Args: { p_session_id: string }
        Returns: {
          ok: boolean
          code?: string
          message?: string
          roster_count?: number
          prepared_at?: string
        }
      }
      save_training_session_attendance: {
        Args: { p_session_id: string; p_marks: Json }
        Returns: Json
      }
      assign_training_session_coach: {
        Args: { p_session_id: string; p_profile_id: string }
        Returns: Json
      }
      revoke_training_session_coach: {
        Args: { p_assignment_id: string }
        Returns: Json
      }
      link_hr_coach_profile: {
        Args: { p_coach_id: string; p_profile_id: string }
        Returns: Json
      }
      change_login_role_member_to_coach: {
        Args: { p_coach_id: string; p_profile_id: string }
        Returns: Json
      }
      get_assigned_session_roster_attendance: {
        Args: { p_session_id: string }
        Returns: Json
      }
      preflight_members_safe_reset: {
        Args: { [_ in never]?: never }
        Returns: Json
      }
      execute_members_safe_reset: {
        Args: { p_confirmation: string; p_fingerprint: string }
        Returns: Json
      }
      get_club_coach_terminology: {
        Args: { [_ in never]?: never }
        Returns: string
      }
      save_club_coach_terminology: {
        Args: { p_terminology: string }
        Returns: Json
      }
      get_communication_sender_settings: {
        Args: { [_ in never]?: never }
        Returns: Json
      }
      save_communication_sender_settings: {
        Args: {
          p_display_name: string
          p_reply_mode: string
          p_reply_to_email: string | null
          p_confirm_reply_to: boolean
          p_branding_enabled: boolean
        }
        Returns: Json
      }
      create_communication_template: {
        Args: {
          p_name: string
          p_category: string
          p_subject: string
          p_html_body: string
          p_text_body: string
        }
        Returns: Json
      }
      create_communication_draft: {
        Args: {
          p_category: string
          p_reply_mode: string
          p_subject: string
          p_html_body: string
          p_text_body: string
          p_template_id: string | null
        }
        Returns: Json
      }
      create_communication_campaign: {
        Args: {
          p_category: string
          p_reply_mode: string
          p_idempotency_key: string
          p_draft_id: string | null
        }
        Returns: Json
      }
      create_communication_message: {
        Args: {
          p_campaign_id: string
          p_subject: string
          p_html_body: string
          p_text_body: string
        }
        Returns: Json
      }
      add_communication_recipient: {
        Args: {
          p_campaign_id: string
          p_message_id: string | null
          p_email: string | null
          p_display_name: string | null
          p_source_kind: string
          p_member_id: number | null
          p_parent_id: number | null
          p_coach_id: string | null
          p_group_id: string | null
          p_program_id: string | null
          p_related_member_ids: number[] | null
        }
        Returns: Json
      }
      transition_communication_message_status: {
        Args: { p_message_id: string; p_next_status: string }
        Returns: Json
      }
      record_communication_delivery_event: {
        Args: {
          p_message_id: string
          p_provider_event_id: string
          p_event_type: string
          p_occurred_at: string | null
        }
        Returns: Json
      }
      save_communication_preference: {
        Args: {
          p_email: string
          p_operational_allowed: boolean
          p_financial_allowed: boolean
          p_marketing_allowed: boolean
        }
        Returns: Json
      }
      add_communication_suppression: {
        Args: {
          p_email: string
          p_reason: string
          p_category: string | null
          p_source_message_id: string | null
        }
        Returns: Json
      }
      update_communication_template: {
        Args: {
          p_template_id: string
          p_name: string
          p_category: string
          p_subject: string
          p_html_body: string
          p_text_body: string
          p_branding_enabled: boolean
        }
        Returns: Json
      }
      delete_communication_template: {
        Args: { p_template_id: string }
        Returns: Json
      }
      update_communication_draft: {
        Args: {
          p_draft_id: string
          p_category: string
          p_subject: string
          p_html_body: string
          p_text_body: string
          p_branding_enabled: boolean
        }
        Returns: Json
      }
      delete_communication_draft: {
        Args: { p_draft_id: string }
        Returns: Json
      }
      set_communication_template_branding: {
        Args: { p_template_id: string; p_branding_enabled: boolean }
        Returns: Json
      }
      set_communication_draft_branding: {
        Args: { p_draft_id: string; p_branding_enabled: boolean }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
