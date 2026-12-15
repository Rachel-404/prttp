--
-- PostgreSQL database dump
--

\restrict bEP4Rska6FHgrfbPUbrhuoHM14ddW5cuZex36ByUXB9diFhdJ0L7jAG8B0VeY7A

-- Dumped from database version 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)
-- Dumped by pg_dump version 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: dispositivos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dispositivos (
    id character varying(64) NOT NULL,
    nombre character varying(120) NOT NULL,
    firmware character varying(32) DEFAULT '1.1.0-http-real'::character varying NOT NULL,
    conectado boolean DEFAULT true NOT NULL,
    rssi integer DEFAULT '-58'::integer,
    alimentacion character varying(64) DEFAULT '5V USB-C'::character varying,
    consumo_ma integer DEFAULT 160,
    psram_ocupada_pct integer DEFAULT 12,
    buffer_tramas integer DEFAULT 0,
    ultimo_heartbeat timestamp with time zone,
    config_red jsonb DEFAULT '{}'::jsonb NOT NULL,
    config_buffer jsonb DEFAULT '{}'::jsonb NOT NULL,
    pinout jsonb DEFAULT '[]'::jsonb NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: telemetria_lecturas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.telemetria_lecturas (
    id bigint NOT NULL,
    ts timestamp with time zone DEFAULT now() NOT NULL,
    dispositivo_id character varying(64) NOT NULL,
    ph double precision,
    ec_us_cm double precision,
    tds_ppm double precision,
    temp_agua_c double precision,
    temp_amb_c double precision,
    hum_amb_pct double precision,
    nivel_pct double precision,
    nivel_cm double precision
);


--
-- Name: telemetria_lecturas_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.telemetria_lecturas_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: telemetria_lecturas_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.telemetria_lecturas_id_seq OWNED BY public.telemetria_lecturas.id;


--
-- Name: telemetria_lecturas id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telemetria_lecturas ALTER COLUMN id SET DEFAULT nextval('public.telemetria_lecturas_id_seq'::regclass);


--
-- Name: dispositivos dispositivos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dispositivos
    ADD CONSTRAINT dispositivos_pkey PRIMARY KEY (id);


--
-- Name: telemetria_lecturas telemetria_lecturas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telemetria_lecturas
    ADD CONSTRAINT telemetria_lecturas_pkey PRIMARY KEY (id);


--
-- Name: idx_telemetria_disp_ts; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_telemetria_disp_ts ON public.telemetria_lecturas USING btree (dispositivo_id, ts DESC);


--
-- Name: idx_telemetria_ts; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_telemetria_ts ON public.telemetria_lecturas USING btree (ts);


--
-- Name: telemetria_lecturas telemetria_lecturas_dispositivo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.telemetria_lecturas
    ADD CONSTRAINT telemetria_lecturas_dispositivo_id_fkey FOREIGN KEY (dispositivo_id) REFERENCES public.dispositivos(id);


--
-- PostgreSQL database dump complete
--

\unrestrict bEP4Rska6FHgrfbPUbrhuoHM14ddW5cuZex36ByUXB9diFhdJ0L7jAG8B0VeY7A

