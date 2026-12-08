package com.axion.hidroponia.service;

import com.axion.hidroponia.model.AuditoriaCambio;
import com.axion.hidroponia.model.TelemetriaLectura;
import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.ColumnText;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfPageEventHelper;
import com.lowagie.text.pdf.PdfWriter;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFFont;
import org.springframework.stereotype.Service;

import java.awt.Color;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.function.Function;

@Service
public class ReporteExportService {

    private static final DateTimeFormatter FMT_FECHA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss");
    private static final DateTimeFormatter FMT_RESUMEN = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");
    private static final ZoneId ZONA_LOCAL = ZoneId.systemDefault();

    private static final byte[] RGB_NAVY = {(byte) 0x0F, (byte) 0x17, (byte) 0x2A};
    private static final byte[] RGB_VERDE_OSCURO = {(byte) 0x16, (byte) 0x65, (byte) 0x34};
    private static final byte[] RGB_VERDE_ACENTO = {(byte) 0x16, (byte) 0xA3, (byte) 0x4A};
    private static final byte[] RGB_VERDE_MENTA = {(byte) 0xF0, (byte) 0xFD, (byte) 0xF4};
    private static final byte[] RGB_VERDE_TEXTO = {(byte) 0xDC, (byte) 0xFC, (byte) 0xE7};
    private static final byte[] RGB_SLATE_HEADER = {(byte) 0x1E, (byte) 0x29, (byte) 0x3B};
    private static final byte[] RGB_SLATE_SUAVE = {(byte) 0xE2, (byte) 0xE8, (byte) 0xF0};
    private static final byte[] RGB_ZEBRA = {(byte) 0xF8, (byte) 0xFA, (byte) 0xFC};
    private static final byte[] RGB_BORDE = {(byte) 0xCB, (byte) 0xD5, (byte) 0xE1};
    private static final byte[] RGB_TEXTO_OSCURO = {(byte) 0x0F, (byte) 0x17, (byte) 0x2A};
    private static final byte[] RGB_BLANCO = {(byte) 0xFF, (byte) 0xFF, (byte) 0xFF};

    public byte[] generarXlsx(List<TelemetriaLectura> lecturas) {
        try (SXSSFWorkbook wb = new SXSSFWorkbook(200); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet("Telemetria");
            sheet.setDisplayGridlines(true);

            DataFormat dataFormat = wb.createDataFormat();
            short fmtDosDec = dataFormat.getFormat("0.00");
            short fmtUnDec = dataFormat.getFormat("0.0");
            short fmtEntero = dataFormat.getFormat("#,##0");

            // Estilos de portada
            XSSFCellStyle estiloTitulo = crearEstiloBase(wb, RGB_NAVY, RGB_BLANCO, 15, true, HorizontalAlignment.LEFT);
            XSSFCellStyle estiloSubtitulo = crearEstiloBase(wb, RGB_VERDE_OSCURO, RGB_VERDE_TEXTO, 10, false, HorizontalAlignment.LEFT);

            // Estilos de resumen de promedios
            XSSFCellStyle estiloResumenLbl = crearEstiloBase(wb, RGB_SLATE_SUAVE, RGB_TEXTO_OSCURO, 9.5f, true, HorizontalAlignment.CENTER);
            aplicarBordes(estiloResumenLbl, RGB_BORDE, BorderStyle.THIN);

            XSSFCellStyle estiloResumenTxt = crearEstiloBase(wb, RGB_VERDE_MENTA, RGB_VERDE_OSCURO, 10, true, HorizontalAlignment.CENTER);
            aplicarBordes(estiloResumenTxt, RGB_BORDE, BorderStyle.THIN);

            XSSFCellStyle estiloResumen2Dec = clonarConFormato(wb, estiloResumenTxt, fmtDosDec);
            XSSFCellStyle estiloResumen1Dec = clonarConFormato(wb, estiloResumenTxt, fmtUnDec);
            XSSFCellStyle estiloResumenInt = clonarConFormato(wb, estiloResumenTxt, fmtEntero);

            // Estilo encabezado de tabla
            XSSFCellStyle estiloHeader = crearEstiloBase(wb, RGB_SLATE_HEADER, RGB_BLANCO, 10.5f, true, HorizontalAlignment.CENTER);
            aplicarBordes(estiloHeader, RGB_BORDE, BorderStyle.THIN);
            estiloHeader.setBorderBottom(BorderStyle.MEDIUM);
            estiloHeader.setBottomBorderColor(new XSSFColor(RGB_VERDE_ACENTO, null));

            // Estilos filas de datos (par / impar)
            XSSFCellStyle textoPar = crearEstiloDatos(wb, RGB_BLANCO, HorizontalAlignment.CENTER, (short) 0);
            XSSFCellStyle textoImpar = crearEstiloDatos(wb, RGB_ZEBRA, HorizontalAlignment.CENTER, (short) 0);
            XSSFCellStyle num2Par = crearEstiloDatos(wb, RGB_BLANCO, HorizontalAlignment.RIGHT, fmtDosDec);
            XSSFCellStyle num2Impar = crearEstiloDatos(wb, RGB_ZEBRA, HorizontalAlignment.RIGHT, fmtDosDec);
            XSSFCellStyle num1Par = crearEstiloDatos(wb, RGB_BLANCO, HorizontalAlignment.RIGHT, fmtUnDec);
            XSSFCellStyle num1Impar = crearEstiloDatos(wb, RGB_ZEBRA, HorizontalAlignment.RIGHT, fmtUnDec);
            XSSFCellStyle num0Par = crearEstiloDatos(wb, RGB_BLANCO, HorizontalAlignment.RIGHT, fmtEntero);
            XSSFCellStyle num0Impar = crearEstiloDatos(wb, RGB_ZEBRA, HorizontalAlignment.RIGHT, fmtEntero);

            int totalCols = 10;

            // Fila 0: Título principal
            Row filaTitulo = sheet.createRow(0);
            filaTitulo.setHeightInPoints(34);
            for (int c = 0; c < totalCols; c++) {
                Cell cell = filaTitulo.createCell(c);
                cell.setCellStyle(estiloTitulo);
                if (c == 0) {
                    cell.setCellValue("AXIÓN - IOT · REPORTE HISTÓRICO DE TELEMETRÍA HIDROPÓNICA");
                }
            }
            sheet.addMergedRegion(new CellRangeAddress(0, 0, 0, totalCols - 1));

            // Fila 1: Metadatos del periodo
            Row filaSub = sheet.createRow(1);
            filaSub.setHeightInPoints(21);
            String periodoTxt = construirTextoPeriodo(lecturas);
            String generadoTxt = OffsetDateTime.now(ZONA_LOCAL).format(FMT_RESUMEN);
            String meta = String.format("Generado: %s   |   Registros: %d   |   Periodo: %s",
                    generadoTxt, lecturas.size(), periodoTxt);
            for (int c = 0; c < totalCols; c++) {
                Cell cell = filaSub.createCell(c);
                cell.setCellStyle(estiloSubtitulo);
                if (c == 0) {
                    cell.setCellValue(meta);
                }
            }
            sheet.addMergedRegion(new CellRangeAddress(1, 1, 0, totalCols - 1));

            // Fila 2: Separador liviano
            Row filaSep1 = sheet.createRow(2);
            filaSep1.setHeightInPoints(8);

            // Filas 3 y 4: Resumen de promedios del periodo
            Row filaResLbl = sheet.createRow(3);
            filaResLbl.setHeightInPoints(20);
            String[] lblRes = {
                    "RESUMEN DEL PERIODO", "Muestras", "pH Prom.", "EC Prom.", "TDS Prom.",
                    "Temp. Agua", "Temp. Aire", "Humedad", "Nivel %", "Nivel cm"
            };
            for (int c = 0; c < totalCols; c++) {
                Cell cell = filaResLbl.createCell(c);
                cell.setCellValue(lblRes[c]);
                cell.setCellStyle(estiloResumenLbl);
            }

            Row filaResVal = sheet.createRow(4);
            filaResVal.setHeightInPoints(22);
            Cell c0 = filaResVal.createCell(0);
            c0.setCellValue("Promedios globales");
            c0.setCellStyle(estiloResumenTxt);

            Cell c1 = filaResVal.createCell(1);
            c1.setCellValue(lecturas.size());
            c1.setCellStyle(estiloResumenInt);

            setPromedioCell(filaResVal, 2, promedio(lecturas, TelemetriaLectura::getPh), estiloResumen2Dec, estiloResumenTxt);
            setPromedioCell(filaResVal, 3, promedio(lecturas, TelemetriaLectura::getEcUsCm), estiloResumenInt, estiloResumenTxt);
            setPromedioCell(filaResVal, 4, promedio(lecturas, TelemetriaLectura::getTdsPpm), estiloResumenInt, estiloResumenTxt);
            setPromedioCell(filaResVal, 5, promedio(lecturas, TelemetriaLectura::getTempAguaC), estiloResumen1Dec, estiloResumenTxt);
            setPromedioCell(filaResVal, 6, promedio(lecturas, TelemetriaLectura::getTempAmbC), estiloResumen1Dec, estiloResumenTxt);
            setPromedioCell(filaResVal, 7, promedio(lecturas, TelemetriaLectura::getHumAmbPct), estiloResumen1Dec, estiloResumenTxt);
            setPromedioCell(filaResVal, 8, promedio(lecturas, TelemetriaLectura::getNivelPct), estiloResumen1Dec, estiloResumenTxt);
            setPromedioCell(filaResVal, 9, promedio(lecturas, TelemetriaLectura::getNivelCm), estiloResumen1Dec, estiloResumenTxt);

            // Fila 5: Separador
            Row filaSep2 = sheet.createRow(5);
            filaSep2.setHeightInPoints(8);

            // Fila 6: Encabezado de tabla
            int headerRowIdx = 6;
            Row header = sheet.createRow(headerRowIdx);
            header.setHeightInPoints(24);
            String[] cols = {
                    "Fecha y Hora", "Dispositivo", "pH", "EC · µS/cm", "TDS · ppm",
                    "Temp. Agua · °C", "Temp. Aire · °C", "Humedad · %", "Nivel · %", "Nivel · cm"
            };
            for (int i = 0; i < cols.length; i++) {
                Cell cell = header.createCell(i);
                cell.setCellValue(cols[i]);
                cell.setCellStyle(estiloHeader);
            }

            // Filas de datos desde fila 7
            int rowIdx = headerRowIdx + 1;
            for (int i = 0; i < lecturas.size(); i++) {
                TelemetriaLectura l = lecturas.get(i);
                boolean par = (i % 2 == 0);
                Row row = sheet.createRow(rowIdx++);
                row.setHeightInPoints(19);

                Cell cFecha = row.createCell(0);
                cFecha.setCellValue(formatearFecha(l.getTs()));
                cFecha.setCellStyle(par ? textoPar : textoImpar);

                Cell cDisp = row.createCell(1);
                cDisp.setCellValue(l.getDispositivoId() != null ? l.getDispositivoId() : "");
                cDisp.setCellStyle(par ? textoPar : textoImpar);

                setDoubleStyled(row, 2, l.getPh(), par ? num2Par : num2Impar);
                setDoubleStyled(row, 3, l.getEcUsCm(), par ? num0Par : num0Impar);
                setDoubleStyled(row, 4, l.getTdsPpm(), par ? num0Par : num0Impar);
                setDoubleStyled(row, 5, l.getTempAguaC(), par ? num1Par : num1Impar);
                setDoubleStyled(row, 6, l.getTempAmbC(), par ? num1Par : num1Impar);
                setDoubleStyled(row, 7, l.getHumAmbPct(), par ? num1Par : num1Impar);
                setDoubleStyled(row, 8, l.getNivelPct(), par ? num1Par : num1Impar);
                setDoubleStyled(row, 9, l.getNivelCm(), par ? num1Par : num1Impar);
            }

            // Anchos de columna calibrados
            int[] anchos = {22, 18, 10, 14, 13, 16, 16, 14, 12, 13};
            for (int c = 0; c < anchos.length; c++) {
                sheet.setColumnWidth(c, anchos[c] * 256);
            }

            sheet.setAutoFilter(new CellRangeAddress(headerRowIdx, Math.max(headerRowIdx, rowIdx - 1), 0, totalCols - 1));
            sheet.createFreezePane(0, headerRowIdx + 1);

            wb.write(out);
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException("No se pudo generar el archivo XLSX", e);
        }
    }

    public byte[] generarPdfAuditoria(List<AuditoriaCambio> registros, String resumenFiltros) {
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Document doc = new Document(PageSize.A4.rotate(), 28, 28, 28, 38);
            PdfWriter writer = PdfWriter.getInstance(doc, out);

            Color colNavy = new Color(0x0F, 0x17, 0x2A);
            Color colVerdeOscuro = new Color(0x16, 0x65, 0x34);
            Color colVerdeAcento = new Color(0x16, 0xA3, 0x4A);
            Color colVerdeTexto = new Color(0xDC, 0xFC, 0xE7);
            Color colSlateHeader = new Color(0x1E, 0x29, 0x3B);
            Color colZebra = new Color(0xF8, 0xFA, 0xFC);
            Color colBorde = new Color(0xCB, 0xD5, 0xE1);
            Color colTexto = new Color(0x0F, 0x17, 0x2A);
            Color colMuted = new Color(0x64, 0x74, 0x8B);

            com.lowagie.text.Font fTitulo = new com.lowagie.text.Font(com.lowagie.text.Font.HELVETICA, 14, com.lowagie.text.Font.BOLD, Color.WHITE);
            com.lowagie.text.Font fSub = new com.lowagie.text.Font(com.lowagie.text.Font.HELVETICA, 9.5f, com.lowagie.text.Font.NORMAL, colVerdeTexto);
            com.lowagie.text.Font fHeader = new com.lowagie.text.Font(com.lowagie.text.Font.HELVETICA, 9.5f, com.lowagie.text.Font.BOLD, Color.WHITE);
            com.lowagie.text.Font fCelda = new com.lowagie.text.Font(com.lowagie.text.Font.HELVETICA, 8.8f, com.lowagie.text.Font.NORMAL, colTexto);
            com.lowagie.text.Font fCeldaBold = new com.lowagie.text.Font(com.lowagie.text.Font.HELVETICA, 8.8f, com.lowagie.text.Font.BOLD, colTexto);
            com.lowagie.text.Font fFooter = new com.lowagie.text.Font(com.lowagie.text.Font.HELVETICA, 8, com.lowagie.text.Font.NORMAL, colMuted);

            writer.setPageEvent(new PdfPageEventHelper() {
                @Override
                public void onEndPage(PdfWriter w, Document d) {
                    float y = d.bottom() - 16;
                    ColumnText.showTextAligned(
                            w.getDirectContent(),
                            Element.ALIGN_LEFT,
                            new Phrase("AXIÓN - IOT · Bitácora inmutable de auditoría", fFooter),
                            d.left(),
                            y,
                            0
                    );
                    ColumnText.showTextAligned(
                            w.getDirectContent(),
                            Element.ALIGN_RIGHT,
                            new Phrase("Página " + w.getPageNumber(), fFooter),
                            d.right(),
                            y,
                            0
                    );
                }
            });

            doc.open();

            // Portada corporativa superior
            PdfPTable banner = new PdfPTable(1);
            banner.setWidthPercentage(100);
            banner.setSpacingAfter(12);

            PdfPCell cTitulo = new PdfPCell(new Phrase("AXIÓN - IOT · BITÁCORA DE AUDITORÍA DE CONFIGURACIÓN", fTitulo));
            cTitulo.setBackgroundColor(colNavy);
            cTitulo.setBorder(Rectangle.NO_BORDER);
            cTitulo.setPaddingTop(12);
            cTitulo.setPaddingBottom(12);
            cTitulo.setPaddingLeft(14);
            cTitulo.setPaddingRight(14);
            banner.addCell(cTitulo);

            String generado = OffsetDateTime.now(ZONA_LOCAL).format(FMT_RESUMEN);
            String filtrosTxt = (resumenFiltros != null && !resumenFiltros.isBlank()) ? resumenFiltros : "Todos los módulos";
            String meta = String.format("Generado: %s   |   Registros: %d   |   Filtros: %s",
                    generado, registros != null ? registros.size() : 0, filtrosTxt);
            PdfPCell cSub = new PdfPCell(new Phrase(meta, fSub));
            cSub.setBackgroundColor(colVerdeOscuro);
            cSub.setBorder(Rectangle.NO_BORDER);
            cSub.setPaddingTop(7);
            cSub.setPaddingBottom(7);
            cSub.setPaddingLeft(14);
            cSub.setPaddingRight(14);
            banner.addCell(cSub);

            doc.add(banner);

            // Tabla de registros
            PdfPTable tabla = new PdfPTable(new float[]{1.45f, 1.5f, 1.65f, 2.55f, 1.45f});
            tabla.setWidthPercentage(100);
            tabla.setHeaderRows(1);

            String[] headers = {"Fecha y Hora", "Módulo", "Parámetro Modificado", "Detalle del Cambio", "Responsable"};
            for (String h : headers) {
                PdfPCell hc = new PdfPCell(new Phrase(h, fHeader));
                hc.setBackgroundColor(colSlateHeader);
                hc.setHorizontalAlignment(Element.ALIGN_LEFT);
                hc.setVerticalAlignment(Element.ALIGN_MIDDLE);
                hc.setPaddingTop(8);
                hc.setPaddingBottom(8);
                hc.setPaddingLeft(8);
                hc.setPaddingRight(8);
                hc.setBorderColor(colBorde);
                hc.setBorderWidth(0.5f);
                hc.setBorderWidthBottom(2f);
                hc.setBorderColorBottom(colVerdeAcento);
                tabla.addCell(hc);
            }

            if (registros == null || registros.isEmpty()) {
                PdfPCell vacia = new PdfPCell(new Phrase("No hay registros de auditoría para los filtros seleccionados.", fCelda));
                vacia.setColspan(5);
                vacia.setHorizontalAlignment(Element.ALIGN_CENTER);
                vacia.setPadding(16);
                vacia.setBorderColor(colBorde);
                vacia.setBorderWidth(0.5f);
                tabla.addCell(vacia);
            } else {
                for (int i = 0; i < registros.size(); i++) {
                    AuditoriaCambio item = registros.get(i);
                    Color fondo = (i % 2 == 0) ? Color.WHITE : colZebra;
                    String fecha = formatearFecha(item.getFechaHora());
                    String modulo = item.getModulo() != null ? item.getModulo() : "";
                    String param = item.getParametro() != null ? item.getParametro() : "";
                    String ant = item.getValorAnterior() != null ? item.getValorAnterior() : "";
                    String nue = item.getValorNuevo() != null ? item.getValorNuevo() : "";
                    String detalle = !ant.isBlank() ? (ant + " -> " + nue) : nue;
                    String usuario = item.getUsuario() != null ? item.getUsuario() : "";

                    String[] vals = {fecha, modulo, param, detalle, usuario};
                    for (int c = 0; c < vals.length; c++) {
                        PdfPCell dc = new PdfPCell(new Phrase(vals[c], c == 1 ? fCeldaBold : fCelda));
                        dc.setBackgroundColor(fondo);
                        dc.setVerticalAlignment(Element.ALIGN_MIDDLE);
                        dc.setPaddingTop(6);
                        dc.setPaddingBottom(6);
                        dc.setPaddingLeft(8);
                        dc.setPaddingRight(8);
                        dc.setBorderColor(colBorde);
                        dc.setBorderWidth(0.5f);
                        tabla.addCell(dc);
                    }
                }
            }

            doc.add(tabla);
            doc.close();
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException("No se pudo generar el archivo PDF de auditoría", e);
        }
    }

    public byte[] generarCsv(List<TelemetriaLectura> lecturas) {
        StringBuilder sb = new StringBuilder("\uFEFF");
        sb.append("FechaHora,Dispositivo,pH,EC_uS_cm,TDS_ppm,TempAgua_C,TempAire_C,Humedad_pct,Nivel_pct,Nivel_cm\n");
        for (TelemetriaLectura l : lecturas) {
            sb.append(l.getTs() != null ? l.getTs() : "").append(',')
              .append(l.getDispositivoId() != null ? l.getDispositivoId() : "").append(',')
              .append(l.getPh() != null ? l.getPh() : "").append(',')
              .append(l.getEcUsCm() != null ? l.getEcUsCm() : "").append(',')
              .append(l.getTdsPpm() != null ? l.getTdsPpm() : "").append(',')
              .append(l.getTempAguaC() != null ? l.getTempAguaC() : "").append(',')
              .append(l.getTempAmbC() != null ? l.getTempAmbC() : "").append(',')
              .append(l.getHumAmbPct() != null ? l.getHumAmbPct() : "").append(',')
              .append(l.getNivelPct() != null ? l.getNivelPct() : "").append(',')
              .append(l.getNivelCm() != null ? l.getNivelCm() : "").append('\n');
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    private XSSFCellStyle crearEstiloBase(
            SXSSFWorkbook wb,
            byte[] rgbFondo,
            byte[] rgbTexto,
            float tamanoPt,
            boolean negrita,
            HorizontalAlignment align) {
        XSSFCellStyle style = (XSSFCellStyle) wb.createCellStyle();
        style.setFillForegroundColor(new XSSFColor(rgbFondo, null));
        style.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        style.setAlignment(align);
        style.setVerticalAlignment(VerticalAlignment.CENTER);

        XSSFFont font = (XSSFFont) wb.createFont();
        font.setFontName("Calibri");
        font.setFontHeightInPoints((short) Math.round(tamanoPt));
        font.setBold(negrita);
        font.setColor(new XSSFColor(rgbTexto, null));
        style.setFont(font);
        return style;
    }

    private XSSFCellStyle crearEstiloDatos(
            SXSSFWorkbook wb,
            byte[] rgbFondo,
            HorizontalAlignment align,
            short dataFormat) {
        XSSFCellStyle style = crearEstiloBase(wb, rgbFondo, RGB_TEXTO_OSCURO, 10, false, align);
        aplicarBordes(style, RGB_BORDE, BorderStyle.THIN);
        if (dataFormat != 0) {
            style.setDataFormat(dataFormat);
        }
        return style;
    }

    private XSSFCellStyle clonarConFormato(SXSSFWorkbook wb, XSSFCellStyle base, short dataFormat) {
        XSSFCellStyle copia = (XSSFCellStyle) wb.createCellStyle();
        copia.cloneStyleFrom(base);
        copia.setDataFormat(dataFormat);
        return copia;
    }

    private void aplicarBordes(XSSFCellStyle style, byte[] rgbBorde, BorderStyle grosor) {
        XSSFColor color = new XSSFColor(rgbBorde, null);
        style.setBorderTop(grosor);
        style.setBorderBottom(grosor);
        style.setBorderLeft(grosor);
        style.setBorderRight(grosor);
        style.setTopBorderColor(color);
        style.setBottomBorderColor(color);
        style.setLeftBorderColor(color);
        style.setRightBorderColor(color);
    }

    private void setDoubleStyled(Row row, int col, Double val, CellStyle style) {
        Cell cell = row.createCell(col);
        cell.setCellStyle(style);
        if (val != null && Double.isFinite(val)) {
            cell.setCellValue(val);
        } else {
            cell.setCellValue("--");
        }
    }

    private void setPromedioCell(Row row, int col, Double prom, CellStyle numStyle, CellStyle txtStyle) {
        Cell cell = row.createCell(col);
        if (prom != null && Double.isFinite(prom)) {
            cell.setCellValue(prom);
            cell.setCellStyle(numStyle);
        } else {
            cell.setCellValue("--");
            cell.setCellStyle(txtStyle);
        }
    }

    private Double promedio(List<TelemetriaLectura> lecturas, Function<TelemetriaLectura, Double> extractor) {
        double suma = 0;
        int n = 0;
        for (TelemetriaLectura l : lecturas) {
            Double v = extractor.apply(l);
            if (v != null && Double.isFinite(v)) {
                suma += v;
                n++;
            }
        }
        return n > 0 ? suma / n : null;
    }

    private String formatearFecha(OffsetDateTime ts) {
        if (ts == null) return "";
        return ts.atZoneSameInstant(ZONA_LOCAL).format(FMT_FECHA_HORA);
    }

    private String construirTextoPeriodo(List<TelemetriaLectura> lecturas) {
        if (lecturas == null || lecturas.isEmpty()) {
            return "Sin registros";
        }
        OffsetDateTime minTs = null;
        OffsetDateTime maxTs = null;
        for (TelemetriaLectura l : lecturas) {
            OffsetDateTime t = l.getTs();
            if (t == null) continue;
            if (minTs == null || t.isBefore(minTs)) minTs = t;
            if (maxTs == null || t.isAfter(maxTs)) maxTs = t;
        }
        if (minTs == null) return "Sin fechas";
        return minTs.atZoneSameInstant(ZONA_LOCAL).format(FMT_RESUMEN)
                + " a "
                + maxTs.atZoneSameInstant(ZONA_LOCAL).format(FMT_RESUMEN);
    }
}
