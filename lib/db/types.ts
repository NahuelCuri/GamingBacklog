
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "books": {
                  Row: {
                    "author": string | null,"created_at": string,"data": NonNullable<Json>,"date_added": string | null,"extra": NonNullable<Json>,"finished": string | null,"genres": (string)[],"id": string,"isbn": string | null,"language": string | null,"pages": number | null,"pub_year": number | null,"review": string | null,"score": number | null,"series": string | null,"started": string | null,"status": string | null,"synopsis": string | null,"title": string | null,"updated_at": string,"user_id": string,"visibility": string,"volume": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author"?: string | null,"created_at"?: string,"data": NonNullable<Json>,"date_added"?: string | null,"extra"?: NonNullable<Json>,"finished"?: string | null,"genres"?: (string)[],"id": string,"isbn"?: string | null,"language"?: string | null,"pages"?: number | null,"pub_year"?: number | null,"review"?: string | null,"score"?: number | null,"series"?: string | null,"started"?: string | null,"status"?: string | null,"synopsis"?: string | null,"title"?: string | null,"updated_at"?: string,"user_id": string,"visibility"?: string,"volume"?: number | null
                  }
                  Update: {
                    "author"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"date_added"?: string | null,"extra"?: NonNullable<Json>,"finished"?: string | null,"genres"?: (string)[],"id"?: string,"isbn"?: string | null,"language"?: string | null,"pages"?: number | null,"pub_year"?: number | null,"review"?: string | null,"score"?: number | null,"series"?: string | null,"started"?: string | null,"status"?: string | null,"synopsis"?: string | null,"title"?: string | null,"updated_at"?: string,"user_id"?: string,"visibility"?: string,"volume"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"cellar_members": {
                  Row: {
                    "cellar_id": string,"created_at": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cellar_id": string,"created_at"?: string,"role"?: string,"user_id": string
                  }
                  Update: {
                    "cellar_id"?: string,"created_at"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cellar_members_cellar_id_fkey"
      columns: ["cellar_id"]
isOneToOne: false
      referencedRelation: "cellars"
      referencedColumns: ["id"]
    }
                  ]
                },"cellars": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"expenses": {
                  Row: {
                    "account": string | null,"amount": number | null,"category": string | null,"created_at": string,"data": NonNullable<Json>,"date": string | null,"extra": NonNullable<Json>,"id": string,"notes": string | null,"title": string | null,"type": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account"?: string | null,"amount"?: number | null,"category"?: string | null,"created_at"?: string,"data": NonNullable<Json>,"date"?: string | null,"extra"?: NonNullable<Json>,"id": string,"notes"?: string | null,"title"?: string | null,"type"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "account"?: string | null,"amount"?: number | null,"category"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"date"?: string | null,"extra"?: NonNullable<Json>,"id"?: string,"notes"?: string | null,"title"?: string | null,"type"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"games": {
                  Row: {
                    "cover_id": string | null,"created_at": string,"data": NonNullable<Json>,"extra": NonNullable<Json>,"hltb": number | null,"hours": number | null,"id": string,"igdb_id": number | null,"owned": boolean,"platform_id": number | null,"price": number | null,"purchase_date": string | null,"release_date": string | null,"review": string | null,"score": number | null,"source": string | null,"status": string | null,"tags": (string)[],"title": string | null,"updated_at": string | null,"user_id": string,"visibility": string,"year_completed": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cover_id"?: string | null,"created_at"?: string,"data": NonNullable<Json>,"extra"?: NonNullable<Json>,"hltb"?: number | null,"hours"?: number | null,"id": string,"igdb_id"?: number | null,"owned"?: boolean,"platform_id"?: number | null,"price"?: number | null,"purchase_date"?: string | null,"release_date"?: string | null,"review"?: string | null,"score"?: number | null,"source"?: string | null,"status"?: string | null,"tags"?: (string)[],"title"?: string | null,"updated_at"?: string | null,"user_id": string,"visibility"?: string,"year_completed"?: number | null
                  }
                  Update: {
                    "cover_id"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"extra"?: NonNullable<Json>,"hltb"?: number | null,"hours"?: number | null,"id"?: string,"igdb_id"?: number | null,"owned"?: boolean,"platform_id"?: number | null,"price"?: number | null,"purchase_date"?: string | null,"release_date"?: string | null,"review"?: string | null,"score"?: number | null,"source"?: string | null,"status"?: string | null,"tags"?: (string)[],"title"?: string | null,"updated_at"?: string | null,"user_id"?: string,"visibility"?: string,"year_completed"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "games_platform_id_fkey"
      columns: ["platform_id"]
isOneToOne: false
      referencedRelation: "platforms"
      referencedColumns: ["id"]
    }
                  ]
                },"goals": {
                  Row: {
                    "collection": string,"target": number,"updated_at": string,"user_id": string,"year": number
                  }
                  ComputedFields: never
                  Insert: {
                    "collection": string,"target": number,"updated_at"?: string,"user_id"?: string,"year": number
                  }
                  Update: {
                    "collection"?: string,"target"?: number,"updated_at"?: string,"user_id"?: string,"year"?: number
                  }
                  Relationships: [
                    
                  ]
                },"migration_rejects": {
                  Row: {
                    "created_at": string,"field": string,"id": number,"reason": string,"row_id": string | null,"table_name": string,"user_id": string | null,"value": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"field": string,"id"?: never,"reason": string,"row_id"?: string | null,"table_name": string,"user_id"?: string | null,"value"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"field"?: string,"id"?: never,"reason"?: string,"row_id"?: string | null,"table_name"?: string,"user_id"?: string | null,"value"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"movies": {
                  Row: {
                    "awards": string | null,"cast": (string)[],"created_at": string,"creator": string | null,"data": NonNullable<Json>,"date_added": string | null,"director": string | null,"ep_length": number | null,"episodes": number | null,"extra": NonNullable<Json>,"finished": string | null,"genres": (string)[],"id": string,"imdb": number | null,"notes": string | null,"rating": number | null,"rt": number | null,"runtime": number | null,"seasons": number | null,"status": string | null,"studio": string | null,"title": string | null,"type": string | null,"updated_at": string,"user_id": string,"visibility": string,"watched_on": string | null,"year": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "awards"?: string | null,"cast"?: (string)[],"created_at"?: string,"creator"?: string | null,"data": NonNullable<Json>,"date_added"?: string | null,"director"?: string | null,"ep_length"?: number | null,"episodes"?: number | null,"extra"?: NonNullable<Json>,"finished"?: string | null,"genres"?: (string)[],"id": string,"imdb"?: number | null,"notes"?: string | null,"rating"?: number | null,"rt"?: number | null,"runtime"?: number | null,"seasons"?: number | null,"status"?: string | null,"studio"?: string | null,"title"?: string | null,"type"?: string | null,"updated_at"?: string,"user_id": string,"visibility"?: string,"watched_on"?: string | null,"year"?: number | null
                  }
                  Update: {
                    "awards"?: string | null,"cast"?: (string)[],"created_at"?: string,"creator"?: string | null,"data"?: NonNullable<Json>,"date_added"?: string | null,"director"?: string | null,"ep_length"?: number | null,"episodes"?: number | null,"extra"?: NonNullable<Json>,"finished"?: string | null,"genres"?: (string)[],"id"?: string,"imdb"?: number | null,"notes"?: string | null,"rating"?: number | null,"rt"?: number | null,"runtime"?: number | null,"seasons"?: number | null,"status"?: string | null,"studio"?: string | null,"title"?: string | null,"type"?: string | null,"updated_at"?: string,"user_id"?: string,"visibility"?: string,"watched_on"?: string | null,"year"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"platforms": {
                  Row: {
                    "family": string,"id": number,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "family": string,"id"?: never,"name": string,"sort_order"?: number
                  }
                  Update: {
                    "family"?: string,"id"?: never,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"trip_cards": {
                  Row: {
                    "added_by": string | null,"country": string | null,"created_at": string,"data": Json | null,"day": number | null,"duration": string | null,"extra": NonNullable<Json>,"id": string,"lat": number | null,"lng": number | null,"notes": string | null,"price": number | null,"priority": string | null,"region": string | null,"sort_order": number | null,"source": string | null,"start_time": string | null,"status": string | null,"tags": (string)[],"title": string | null,"trip_id": string | null,"type": string | null,"updated_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"country"?: string | null,"created_at"?: string,"data"?: Json | null,"day"?: number | null,"duration"?: string | null,"extra"?: NonNullable<Json>,"id": string,"lat"?: number | null,"lng"?: number | null,"notes"?: string | null,"price"?: number | null,"priority"?: string | null,"region"?: string | null,"sort_order"?: number | null,"source"?: string | null,"start_time"?: string | null,"status"?: string | null,"tags"?: (string)[],"title"?: string | null,"trip_id"?: string | null,"type"?: string | null,"updated_at"?: string | null
                  }
                  Update: {
                    "added_by"?: string | null,"country"?: string | null,"created_at"?: string,"data"?: Json | null,"day"?: number | null,"duration"?: string | null,"extra"?: NonNullable<Json>,"id"?: string,"lat"?: number | null,"lng"?: number | null,"notes"?: string | null,"price"?: number | null,"priority"?: string | null,"region"?: string | null,"sort_order"?: number | null,"source"?: string | null,"start_time"?: string | null,"status"?: string | null,"tags"?: (string)[],"title"?: string | null,"trip_id"?: string | null,"type"?: string | null,"updated_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_cards_trip_fk"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trip_shares": {
                  Row: {
                    "created_at": string,"role": string,"trip_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"role"?: string,"trip_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"role"?: string,"trip_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trip_shares_trip_id_fkey"
      columns: ["trip_id"]
isOneToOne: false
      referencedRelation: "trips"
      referencedColumns: ["id"]
    }
                  ]
                },"trips": {
                  Row: {
                    "added_by": string | null,"budget": number | null,"companions": NonNullable<Json>,"cover": string | null,"created_at": string,"currency": string,"data": Json | null,"day_count": number | null,"end_date": string | null,"extra": NonNullable<Json>,"id": string,"name": string | null,"owner_id": string,"start_date": string | null,"subtitle": string | null,"updated_at": string | null,"visibility": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"budget"?: number | null,"companions"?: NonNullable<Json>,"cover"?: string | null,"created_at"?: string,"currency"?: string,"data"?: Json | null,"day_count"?: number | null,"end_date"?: string | null,"extra"?: NonNullable<Json>,"id": string,"name"?: string | null,"owner_id"?: string,"start_date"?: string | null,"subtitle"?: string | null,"updated_at"?: string | null,"visibility"?: string
                  }
                  Update: {
                    "added_by"?: string | null,"budget"?: number | null,"companions"?: NonNullable<Json>,"cover"?: string | null,"created_at"?: string,"currency"?: string,"data"?: Json | null,"day_count"?: number | null,"end_date"?: string | null,"extra"?: NonNullable<Json>,"id"?: string,"name"?: string | null,"owner_id"?: string,"start_date"?: string | null,"subtitle"?: string | null,"updated_at"?: string | null,"visibility"?: string
                  }
                  Relationships: [
                    
                  ]
                },"wine_members": {
                  Row: {
                    "user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "user_id": string
                  }
                  Update: {
                    "user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"wines": {
                  Row: {
                    "added_by": string | null,"aging": string | null,"awards": string | null,"cellar_id": string | null,"created_at": string,"data": NonNullable<Json>,"extra": NonNullable<Json>,"grape": (string)[],"id": string,"notes": string | null,"pairings": (string)[],"region": string | null,"status": string | null,"storage": string | null,"title": string | null,"updated_at": string,"vintage": number | null,"visibility": string,"winery": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"aging"?: string | null,"awards"?: string | null,"cellar_id"?: string | null,"created_at"?: string,"data": NonNullable<Json>,"extra"?: NonNullable<Json>,"grape"?: (string)[],"id": string,"notes"?: string | null,"pairings"?: (string)[],"region"?: string | null,"status"?: string | null,"storage"?: string | null,"title"?: string | null,"updated_at"?: string,"vintage"?: number | null,"visibility"?: string,"winery"?: string | null
                  }
                  Update: {
                    "added_by"?: string | null,"aging"?: string | null,"awards"?: string | null,"cellar_id"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"extra"?: NonNullable<Json>,"grape"?: (string)[],"id"?: string,"notes"?: string | null,"pairings"?: (string)[],"region"?: string | null,"status"?: string | null,"storage"?: string | null,"title"?: string | null,"updated_at"?: string,"vintage"?: number | null,"visibility"?: string,"winery"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "wines_cellar_id_fkey"
      columns: ["cellar_id"]
isOneToOne: false
      referencedRelation: "cellars"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "admin_usage":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"can_edit_trip":
{ Args: { "t": string }; Returns: boolean
                           },
"can_read_trip":
{ Args: { "t": string }; Returns: boolean
                           },
"is_cellar_member":
{ Args: { "p_cellar": string }; Returns: boolean
                           },
"is_trip_owner":
{ Args: { "t": string }; Returns: boolean
                           },
"share_trip":
{ Args: { "p_email": string,"p_trip": string }; Returns: string
                           },
"trip_people":
{ Args: Record<PropertyKey, never>; Returns: {
              "email": string,"role": string,"trip_id": string,"user_id": string
            }[]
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
