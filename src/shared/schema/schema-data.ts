/* Generated from document.schema.json by scripts/generate-schema-types.mjs. Do not edit. */

import type { JsonSchema } from './validate.js';

export const documentSchema: JsonSchema = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://obelisk.app/schema/format-1/document.schema.json",
  "title": "ObeliskFormat1",
  "$ref": "#/$defs/document",
  "$defs": {
    "document": {
      "title": "Document",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "view",
        "page",
        "header",
        "footer",
        "blocks"
      ],
      "properties": {
        "view": {
          "enum": [
            "pages",
            "pageless"
          ]
        },
        "pagelessWidth": {
          "$ref": "#/$defs/pagelessWidth"
        },
        "page": {
          "$ref": "#/$defs/pageSetup"
        },
        "header": {
          "$ref": "#/$defs/headerParagraph"
        },
        "footer": {
          "$ref": "#/$defs/headerParagraph"
        },
        "defaultLineSpacing": {
          "$ref": "#/$defs/lineSpacing"
        },
        "defaultParagraph": {
          "$ref": "#/$defs/defaultParagraphFormat"
        },
        "blocks": {
          "type": "array",
          "maxItems": 20000,
          "items": {
            "$ref": "#/$defs/block"
          }
        }
      }
    },
    "pagelessWidth": {
      "title": "PagelessWidth",
      "enum": [
        "narrow",
        "medium",
        "wide"
      ]
    },
    "pageSetup": {
      "title": "PageSetup",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "paper",
        "orientation",
        "margins"
      ],
      "properties": {
        "paper": {
          "const": "letter"
        },
        "orientation": {
          "enum": [
            "portrait",
            "landscape"
          ]
        },
        "margins": {
          "$ref": "#/$defs/margins"
        }
      }
    },
    "margins": {
      "title": "Margins",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "top",
        "right",
        "bottom",
        "left"
      ],
      "properties": {
        "top": {
          "$ref": "#/$defs/marginInches"
        },
        "right": {
          "$ref": "#/$defs/marginInches"
        },
        "bottom": {
          "$ref": "#/$defs/marginInches"
        },
        "left": {
          "$ref": "#/$defs/marginInches"
        }
      }
    },
    "marginInches": {
      "title": "MarginInches",
      "type": "number",
      "minimum": 0.25,
      "maximum": 3
    },
    "lineSpacing": {
      "title": "LineSpacing",
      "type": "string",
      "enum": [
        "single",
        "1.15",
        "1.25",
        "1.5",
        "double",
        "atLeast",
        "exactly",
        "multiple"
      ]
    },
    "lineSpacingAt": {
      "title": "LineSpacingAt",
      "type": "number",
      "minimum": 0.25,
      "maximum": 72
    },
    "indents": {
      "title": "Indents",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "left",
        "first",
        "hanging"
      ],
      "properties": {
        "left": {
          "type": "number",
          "minimum": 0,
          "maximum": 3,
          "multipleOf": 0.25
        },
        "right": {
          "type": "number",
          "minimum": 0,
          "maximum": 3,
          "multipleOf": 0.25
        },
        "first": {
          "type": "number",
          "minimum": 0,
          "maximum": 1,
          "multipleOf": 0.25
        },
        "hanging": {
          "type": "number",
          "minimum": 0,
          "maximum": 1,
          "multipleOf": 0.25
        }
      }
    },
    "defaultParagraphFormat": {
      "title": "DefaultParagraphFormat",
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "align": {
          "enum": [
            "left",
            "center",
            "right",
            "justify"
          ]
        },
        "lineSpacing": {
          "$ref": "#/$defs/lineSpacing"
        },
        "lineSpacingAt": {
          "$ref": "#/$defs/lineSpacingAt"
        },
        "spaceBefore": {
          "enum": [
            0,
            6,
            12,
            18,
            24
          ]
        },
        "spaceAfter": {
          "enum": [
            0,
            6,
            8,
            12,
            18,
            24
          ]
        },
        "indents": {
          "$ref": "#/$defs/indents"
        },
        "dontAddSpaceBetweenSameStyle": {
          "type": "boolean"
        }
      }
    },
    "blockId": {
      "title": "BlockId",
      "type": "string",
      "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
    },
    "sha256": {
      "title": "Sha256",
      "type": "string",
      "pattern": "^[0-9a-f]{64}$"
    },
    "color": {
      "title": "Color",
      "type": "string",
      "pattern": "^#[0-9A-Fa-f]{6}$"
    },
    "textMarks": {
      "title": "TextMarks",
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "bold": {
          "type": "boolean"
        },
        "italic": {
          "type": "boolean"
        },
        "underline": {
          "type": "boolean"
        },
        "strike": {
          "type": "boolean"
        },
        "code": {
          "type": "boolean"
        },
        "superscript": {
          "type": "boolean"
        },
        "subscript": {
          "type": "boolean"
        },
        "font": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "size": {
          "enum": [
            8,
            9,
            10,
            11,
            12,
            14,
            16,
            18,
            20,
            24,
            28,
            36,
            48,
            72
          ]
        },
        "color": {
          "$ref": "#/$defs/color"
        },
        "highlight": {
          "$ref": "#/$defs/color"
        }
      }
    },
    "textRun": {
      "title": "TextRun",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "text"
      ],
      "properties": {
        "type": {
          "const": "text"
        },
        "text": {
          "type": "string",
          "minLength": 1,
          "maxLength": 100000
        },
        "marks": {
          "$ref": "#/$defs/textMarks"
        }
      }
    },
    "linkRun": {
      "title": "LinkRun",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "address",
        "text"
      ],
      "properties": {
        "type": {
          "const": "link"
        },
        "address": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2048
        },
        "text": {
          "type": "string",
          "minLength": 1,
          "maxLength": 100000
        }
      }
    },
    "inlineFormula": {
      "title": "InlineFormula",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "latex"
      ],
      "properties": {
        "type": {
          "const": "inlineFormula"
        },
        "latex": {
          "type": "string",
          "minLength": 1,
          "maxLength": 10000
        }
      }
    },
    "dateChip": {
      "title": "DateChip",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "dateTime",
        "format"
      ],
      "properties": {
        "type": {
          "const": "dateChip"
        },
        "dateTime": {
          "type": "string",
          "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$"
        },
        "format": {
          "enum": [
            "windows-short",
            "windows-long",
            "month-day-year",
            "day-month-year",
            "iso-date",
            "short-date-time",
            "time"
          ]
        }
      }
    },
    "pageField": {
      "title": "PageField",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "kind",
        "format"
      ],
      "properties": {
        "type": {
          "const": "pageField"
        },
        "kind": {
          "enum": [
            "page",
            "pages"
          ]
        },
        "format": {
          "enum": [
            "decimal",
            "roman",
            "page-of-n"
          ]
        }
      }
    },
    "bodyInline": {
      "title": "BodyInline",
      "oneOf": [
        {
          "$ref": "#/$defs/textRun"
        },
        {
          "$ref": "#/$defs/linkRun"
        },
        {
          "$ref": "#/$defs/inlineFormula"
        },
        {
          "$ref": "#/$defs/dateChip"
        }
      ]
    },
    "headerInline": {
      "title": "HeaderInline",
      "oneOf": [
        {
          "$ref": "#/$defs/textRun"
        },
        {
          "$ref": "#/$defs/pageField"
        }
      ]
    },
    "headerParagraph": {
      "title": "HeaderParagraph",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "align",
        "lineSpacing",
        "spaceBefore",
        "spaceAfter",
        "indents",
        "content"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right",
            "justify"
          ]
        },
        "lineSpacing": {
          "$ref": "#/$defs/lineSpacing"
        },
        "spaceBefore": {
          "enum": [
            0,
            6,
            12,
            18,
            24
          ]
        },
        "spaceAfter": {
          "enum": [
            0,
            6,
            8,
            12,
            18,
            24
          ]
        },
        "indents": {
          "$ref": "#/$defs/indents"
        },
        "content": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/headerInline"
          }
        }
      }
    },
    "paragraphBlock": {
      "title": "ParagraphBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "align",
        "spaceBefore",
        "indents",
        "content"
      ],
      "properties": {
        "type": {
          "const": "paragraph"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right",
            "justify"
          ]
        },
        "lineSpacing": {
          "$ref": "#/$defs/lineSpacing"
        },
        "lineSpacingAt": {
          "$ref": "#/$defs/lineSpacingAt"
        },
        "dontAddSpaceBetweenSameStyle": {
          "type": "boolean"
        },
        "spaceBefore": {
          "enum": [
            0,
            6,
            12,
            18,
            24
          ]
        },
        "spaceAfter": {
          "enum": [
            0,
            6,
            8,
            12,
            18,
            24
          ]
        },
        "indents": {
          "$ref": "#/$defs/indents"
        },
        "content": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/bodyInline"
          }
        }
      }
    },
    "headingBlock": {
      "title": "HeadingBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "level",
        "content"
      ],
      "properties": {
        "type": {
          "const": "heading"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "level": {
          "type": "integer",
          "minimum": 1,
          "maximum": 6
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right",
            "justify"
          ]
        },
        "lineSpacing": {
          "$ref": "#/$defs/lineSpacing"
        },
        "lineSpacingAt": {
          "$ref": "#/$defs/lineSpacingAt"
        },
        "spaceBefore": {
          "enum": [
            0,
            6,
            12,
            18,
            24
          ]
        },
        "spaceAfter": {
          "enum": [
            0,
            6,
            8,
            12,
            18,
            24
          ]
        },
        "indents": {
          "$ref": "#/$defs/indents"
        },
        "content": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/bodyInline"
          }
        }
      }
    },
    "plainListItem": {
      "title": "PlainListItem",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "level",
        "content"
      ],
      "properties": {
        "level": {
          "type": "integer",
          "minimum": 0,
          "maximum": 5
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right",
            "justify"
          ]
        },
        "lineSpacing": {
          "$ref": "#/$defs/lineSpacing"
        },
        "lineSpacingAt": {
          "$ref": "#/$defs/lineSpacingAt"
        },
        "spaceBefore": {
          "enum": [
            0,
            6,
            12,
            18,
            24
          ]
        },
        "spaceAfter": {
          "enum": [
            0,
            6,
            8,
            12,
            18,
            24
          ]
        },
        "content": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/bodyInline"
          }
        }
      }
    },
    "checkListItem": {
      "title": "CheckListItem",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "level",
        "checked",
        "content"
      ],
      "properties": {
        "level": {
          "type": "integer",
          "minimum": 0,
          "maximum": 5
        },
        "checked": {
          "type": "boolean"
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right",
            "justify"
          ]
        },
        "lineSpacing": {
          "$ref": "#/$defs/lineSpacing"
        },
        "lineSpacingAt": {
          "$ref": "#/$defs/lineSpacingAt"
        },
        "spaceBefore": {
          "enum": [
            0,
            6,
            12,
            18,
            24
          ]
        },
        "spaceAfter": {
          "enum": [
            0,
            6,
            8,
            12,
            18,
            24
          ]
        },
        "content": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/bodyInline"
          }
        }
      }
    },
    "bulletListBlock": {
      "title": "BulletListBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "style",
        "items"
      ],
      "properties": {
        "type": {
          "const": "list"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "style": {
          "const": "bulleted"
        },
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/plainListItem"
          }
        }
      }
    },
    "numberedListBlock": {
      "title": "NumberedListBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "style",
        "items"
      ],
      "properties": {
        "type": {
          "const": "list"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "style": {
          "const": "numbered"
        },
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/plainListItem"
          }
        }
      }
    },
    "checklistBlock": {
      "title": "ChecklistBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "style",
        "items"
      ],
      "properties": {
        "type": {
          "const": "list"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "style": {
          "const": "checklist"
        },
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/checkListItem"
          }
        }
      }
    },
    "quoteBlock": {
      "title": "QuoteBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "content"
      ],
      "properties": {
        "type": {
          "const": "quote"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right",
            "justify"
          ]
        },
        "lineSpacing": {
          "$ref": "#/$defs/lineSpacing"
        },
        "lineSpacingAt": {
          "$ref": "#/$defs/lineSpacingAt"
        },
        "spaceBefore": {
          "enum": [
            0,
            6,
            12,
            18,
            24
          ]
        },
        "spaceAfter": {
          "enum": [
            0,
            6,
            8,
            12,
            18,
            24
          ]
        },
        "content": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/bodyInline"
          }
        }
      }
    },
    "codeBlock": {
      "title": "CodeBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "text"
      ],
      "properties": {
        "type": {
          "const": "code"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "text": {
          "type": "string",
          "maxLength": 100000
        },
        "language": {
          "type": "string",
          "maxLength": 32
        }
      }
    },
    "dividerBlock": {
      "title": "DividerBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id"
      ],
      "properties": {
        "type": {
          "const": "divider"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        }
      }
    },
    "pageBreakBlock": {
      "title": "PageBreakBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id"
      ],
      "properties": {
        "type": {
          "const": "pageBreak"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        }
      }
    },
    "columnWidth": {
      "title": "ColumnWidth",
      "type": "number",
      "exclusiveMinimum": 0,
      "maximum": 11
    },
    "textCell": {
      "title": "TextCell",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "content"
      ],
      "properties": {
        "kind": {
          "const": "text"
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right",
            "justify"
          ]
        },
        "content": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/bodyInline"
          }
        }
      }
    },
    "formulaCell": {
      "title": "FormulaCell",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "source"
      ],
      "properties": {
        "kind": {
          "const": "formula"
        },
        "source": {
          "type": "string",
          "minLength": 1,
          "maxLength": 10000
        }
      }
    },
    "tableCell": {
      "title": "TableCell",
      "oneOf": [
        {
          "$ref": "#/$defs/textCell"
        },
        {
          "$ref": "#/$defs/formulaCell"
        }
      ]
    },
    "tableRow": {
      "title": "TableRow",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "cells"
      ],
      "properties": {
        "cells": {
          "type": "array",
          "minItems": 1,
          "maxItems": 26,
          "items": {
            "$ref": "#/$defs/tableCell"
          }
        }
      }
    },
    "tableBlock": {
      "title": "TableBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "headerRow",
        "columnWidths",
        "rows"
      ],
      "properties": {
        "type": {
          "const": "table"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "headerRow": {
          "type": "boolean"
        },
        "columnWidths": {
          "type": "array",
          "minItems": 1,
          "maxItems": 26,
          "items": {
            "$ref": "#/$defs/columnWidth"
          }
        },
        "rows": {
          "type": "array",
          "minItems": 1,
          "maxItems": 200,
          "items": {
            "$ref": "#/$defs/tableRow"
          }
        }
      }
    },
    "imageBlock": {
      "title": "ImageBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "sha256",
        "width",
        "rotation",
        "flipHorizontal",
        "flipVertical",
        "alt"
      ],
      "properties": {
        "type": {
          "const": "image"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "sha256": {
          "$ref": "#/$defs/sha256"
        },
        "width": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 11
        },
        "height": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 44
        },
        "rotation": {
          "enum": [
            0,
            90,
            180,
            270
          ]
        },
        "flipHorizontal": {
          "type": "boolean"
        },
        "flipVertical": {
          "type": "boolean"
        },
        "alt": {
          "type": "string",
          "maxLength": 500
        },
        "drawing": {
          "$ref": "#/$defs/drawingLayer"
        },
        "drawingHidden": {
          "type": "boolean"
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right"
          ]
        },
        "indents": {
          "$ref": "#/$defs/indents"
        }
      }
    },
    "formulaBlock": {
      "title": "FormulaBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "latex"
      ],
      "properties": {
        "type": {
          "const": "formula"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "latex": {
          "type": "string",
          "minLength": 1,
          "maxLength": 10000
        }
      }
    },
    "column": {
      "title": "Column",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "share",
        "blocks"
      ],
      "properties": {
        "share": {
          "type": "number",
          "minimum": 0.15,
          "maximum": 1
        },
        "blocks": {
          "type": "array",
          "maxItems": 20000,
          "items": {
            "$ref": "#/$defs/nestedBlock"
          }
        }
      }
    },
    "columnsBlock": {
      "title": "ColumnsBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "columns"
      ],
      "properties": {
        "type": {
          "const": "columns"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "columns": {
          "type": "array",
          "minItems": 2,
          "maxItems": 4,
          "items": {
            "$ref": "#/$defs/column"
          }
        }
      }
    },
    "point": {
      "title": "Point",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "x",
        "y"
      ],
      "properties": {
        "x": {
          "type": "number"
        },
        "y": {
          "type": "number"
        }
      }
    },
    "stroke": {
      "title": "Stroke",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "points",
        "width",
        "color"
      ],
      "properties": {
        "points": {
          "type": "array",
          "minItems": 1,
          "maxItems": 100000,
          "items": {
            "$ref": "#/$defs/point"
          }
        },
        "width": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 8000
        },
        "color": {
          "$ref": "#/$defs/color"
        },
        "highlighter": {
          "type": "boolean"
        }
      }
    },
    "drawingLayer": {
      "title": "DrawingLayer",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "width",
        "height",
        "strokes"
      ],
      "properties": {
        "width": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8000
        },
        "strokes": {
          "type": "array",
          "maxItems": 2000,
          "items": {
            "$ref": "#/$defs/stroke"
          }
        }
      }
    },
    "canvasGridSettings": {
      "title": "CanvasGridSettings",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "size",
        "visible",
        "snap"
      ],
      "properties": {
        "size": {
          "type": "integer",
          "minimum": 4,
          "maximum": 64
        },
        "visible": {
          "type": "boolean"
        },
        "snap": {
          "type": "boolean"
        }
      }
    },
    "canvasInkObject": {
      "title": "CanvasInkObject",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "id",
        "x",
        "y",
        "width",
        "height",
        "strokes"
      ],
      "properties": {
        "kind": {
          "const": "ink"
        },
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "x": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "y": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "width": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "rotation": {
          "enum": [
            0,
            90,
            180,
            270
          ]
        },
        "strokes": {
          "type": "array",
          "maxItems": 2000,
          "items": {
            "$ref": "#/$defs/stroke"
          }
        }
      }
    },
    "canvasDiagramObject": {
      "title": "CanvasDiagramObject",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "id",
        "x",
        "y",
        "width",
        "height",
        "canvas"
      ],
      "properties": {
        "kind": {
          "const": "diagram"
        },
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "x": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "y": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "width": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "rotation": {
          "enum": [
            0,
            90,
            180,
            270
          ]
        },
        "source": {
          "type": "string",
          "maxLength": 50000
        },
        "canvas": {
          "$ref": "#/$defs/diagramCanvas"
        }
      }
    },
    "canvasImageObject": {
      "title": "CanvasImageObject",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "id",
        "x",
        "y",
        "width",
        "height",
        "sha256"
      ],
      "properties": {
        "kind": {
          "const": "image"
        },
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "x": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "y": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "width": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "rotation": {
          "enum": [
            0,
            90,
            180,
            270
          ]
        },
        "sha256": {
          "$ref": "#/$defs/sha256"
        },
        "alt": {
          "type": "string",
          "maxLength": 500
        }
      }
    },
    "canvasSignatureObject": {
      "title": "CanvasSignatureObject",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "id",
        "x",
        "y",
        "width",
        "height",
        "sha256"
      ],
      "properties": {
        "kind": {
          "const": "signature"
        },
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "x": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "y": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "width": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "rotation": {
          "enum": [
            0,
            90,
            180,
            270
          ]
        },
        "sha256": {
          "$ref": "#/$defs/sha256"
        }
      }
    },
    "canvasStrokeObject": {
      "title": "CanvasStrokeObject",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "id",
        "points",
        "width",
        "color"
      ],
      "properties": {
        "kind": {
          "const": "stroke"
        },
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "points": {
          "type": "array",
          "minItems": 1,
          "maxItems": 100000,
          "items": {
            "$ref": "#/$defs/point"
          }
        },
        "width": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 8000
        },
        "color": {
          "$ref": "#/$defs/color"
        },
        "highlighter": {
          "type": "boolean"
        }
      }
    },
    "canvasShapeObject": {
      "title": "CanvasShapeObject",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "id",
        "shape",
        "x",
        "y",
        "width",
        "height",
        "text",
        "fill",
        "stroke",
        "textColor"
      ],
      "properties": {
        "kind": {
          "const": "shape"
        },
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "shape": {
          "enum": [
            "rectangle",
            "rounded-rect",
            "ellipse",
            "diamond",
            "parallelogram",
            "cylinder",
            "text"
          ]
        },
        "x": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "y": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "width": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "text": {
          "type": "string",
          "maxLength": 500
        },
        "fill": {
          "$ref": "#/$defs/color"
        },
        "stroke": {
          "$ref": "#/$defs/color"
        },
        "textColor": {
          "$ref": "#/$defs/color"
        }
      }
    },
    "canvasConnectorObject": {
      "title": "CanvasConnectorObject",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "id",
        "x1",
        "y1",
        "x2",
        "y2",
        "label",
        "stroke",
        "strokeWidth",
        "arrow"
      ],
      "properties": {
        "kind": {
          "const": "connector"
        },
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "from": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "to": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "x1": {
          "type": "number",
          "minimum": 0,
          "maximum": 8000
        },
        "y1": {
          "type": "number",
          "minimum": 0,
          "maximum": 8000
        },
        "x2": {
          "type": "number",
          "minimum": 0,
          "maximum": 8000
        },
        "y2": {
          "type": "number",
          "minimum": 0,
          "maximum": 8000
        },
        "label": {
          "type": "string",
          "maxLength": 200
        },
        "stroke": {
          "$ref": "#/$defs/color"
        },
        "strokeWidth": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 64
        },
        "arrow": {
          "enum": [
            "end",
            "start",
            "both",
            "none"
          ]
        }
      }
    },
    "canvasTextObject": {
      "title": "CanvasTextObject",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "id",
        "x",
        "y",
        "width",
        "height",
        "text",
        "fill",
        "textColor"
      ],
      "properties": {
        "kind": {
          "const": "text"
        },
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "x": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "y": {
          "type": "integer",
          "minimum": 0,
          "maximum": 8000
        },
        "width": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 8,
          "maximum": 8000
        },
        "text": {
          "type": "string",
          "maxLength": 500
        },
        "fill": {
          "$ref": "#/$defs/color"
        },
        "stroke": {
          "$ref": "#/$defs/color"
        },
        "textColor": {
          "$ref": "#/$defs/color"
        }
      }
    },
    "canvasObject": {
      "title": "CanvasObject",
      "oneOf": [
        {
          "$ref": "#/$defs/canvasStrokeObject"
        },
        {
          "$ref": "#/$defs/canvasShapeObject"
        },
        {
          "$ref": "#/$defs/canvasConnectorObject"
        },
        {
          "$ref": "#/$defs/canvasImageObject"
        },
        {
          "$ref": "#/$defs/canvasTextObject"
        },
        {
          "$ref": "#/$defs/canvasSignatureObject"
        },
        {
          "$ref": "#/$defs/canvasInkObject"
        },
        {
          "$ref": "#/$defs/canvasDiagramObject"
        }
      ]
    },
    "canvasBlock": {
      "title": "CanvasBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "width",
        "height",
        "grid",
        "objects"
      ],
      "properties": {
        "type": {
          "const": "canvas"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "width": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8000
        },
        "grid": {
          "$ref": "#/$defs/canvasGridSettings"
        },
        "objects": {
          "type": "array",
          "maxItems": 200,
          "items": {
            "$ref": "#/$defs/canvasObject"
          }
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right"
          ]
        },
        "indents": {
          "$ref": "#/$defs/indents"
        }
      }
    },
    "drawingBlock": {
      "title": "DrawingBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "width",
        "height",
        "strokes"
      ],
      "properties": {
        "type": {
          "const": "drawing"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "width": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8000
        },
        "strokes": {
          "type": "array",
          "maxItems": 2000,
          "items": {
            "$ref": "#/$defs/stroke"
          }
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right"
          ]
        },
        "indents": {
          "$ref": "#/$defs/indents"
        }
      }
    },
    "signatureBlock": {
      "title": "SignatureBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "sha256",
        "line",
        "width",
        "labels",
        "align",
        "blank"
      ],
      "properties": {
        "type": {
          "const": "signature"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "sha256": {
          "$ref": "#/$defs/sha256"
        },
        "line": {
          "type": "boolean"
        },
        "width": {
          "type": "number",
          "minimum": 1.5,
          "maximum": 4
        },
        "height": {
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 4
        },
        "labels": {
          "type": "array",
          "maxItems": 2,
          "items": {
            "type": "string",
            "maxLength": 100
          }
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right"
          ]
        },
        "blank": {
          "type": "boolean"
        }
      }
    },
    "diagramShape": {
      "title": "DiagramShape",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "kind",
        "x",
        "y",
        "width",
        "height",
        "text",
        "fill",
        "stroke",
        "textColor"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40,
          "pattern": "^[A-Za-z0-9_-]+$"
        },
        "kind": {
          "enum": [
            "rectangle",
            "rounded-rect",
            "ellipse",
            "diamond",
            "parallelogram",
            "cylinder",
            "text"
          ]
        },
        "x": {
          "type": "integer",
          "minimum": 0,
          "maximum": 4000
        },
        "y": {
          "type": "integer",
          "minimum": 0,
          "maximum": 4000
        },
        "width": {
          "type": "integer",
          "minimum": 8,
          "maximum": 4000
        },
        "height": {
          "type": "integer",
          "minimum": 8,
          "maximum": 4000
        },
        "text": {
          "type": "string",
          "maxLength": 500
        },
        "fill": {
          "$ref": "#/$defs/color"
        },
        "stroke": {
          "$ref": "#/$defs/color"
        },
        "textColor": {
          "$ref": "#/$defs/color"
        }
      }
    },
    "diagramConnector": {
      "title": "DiagramConnector",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "from",
        "to",
        "label",
        "stroke"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40,
          "pattern": "^[A-Za-z0-9_-]+$"
        },
        "from": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "to": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "label": {
          "type": "string",
          "maxLength": 200
        },
        "stroke": {
          "$ref": "#/$defs/color"
        },
        "strokeWidth": {
          "type": "integer",
          "minimum": 1,
          "maximum": 6
        },
        "arrow": {
          "enum": [
            "none",
            "end"
          ]
        }
      }
    },
    "diagramCanvas": {
      "title": "DiagramCanvas",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "width",
        "height",
        "shapes",
        "connectors"
      ],
      "properties": {
        "width": {
          "type": "integer",
          "minimum": 80,
          "maximum": 4000
        },
        "height": {
          "type": "integer",
          "minimum": 80,
          "maximum": 4000
        },
        "shapes": {
          "type": "array",
          "maxItems": 200,
          "items": {
            "$ref": "#/$defs/diagramShape"
          }
        },
        "connectors": {
          "type": "array",
          "maxItems": 400,
          "items": {
            "$ref": "#/$defs/diagramConnector"
          }
        }
      }
    },
    "diagramBlock": {
      "title": "DiagramBlock",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "id",
        "source"
      ],
      "properties": {
        "type": {
          "const": "diagram"
        },
        "id": {
          "$ref": "#/$defs/blockId"
        },
        "source": {
          "type": "string",
          "minLength": 1,
          "maxLength": 50000
        },
        "canvas": {
          "$ref": "#/$defs/diagramCanvas"
        },
        "align": {
          "enum": [
            "left",
            "center",
            "right"
          ]
        },
        "indents": {
          "$ref": "#/$defs/indents"
        }
      }
    },
    "nestedBlock": {
      "title": "NestedBlock",
      "oneOf": [
        {
          "$ref": "#/$defs/paragraphBlock"
        },
        {
          "$ref": "#/$defs/headingBlock"
        },
        {
          "$ref": "#/$defs/bulletListBlock"
        },
        {
          "$ref": "#/$defs/numberedListBlock"
        },
        {
          "$ref": "#/$defs/checklistBlock"
        },
        {
          "$ref": "#/$defs/quoteBlock"
        },
        {
          "$ref": "#/$defs/codeBlock"
        },
        {
          "$ref": "#/$defs/dividerBlock"
        },
        {
          "$ref": "#/$defs/tableBlock"
        },
        {
          "$ref": "#/$defs/imageBlock"
        },
        {
          "$ref": "#/$defs/formulaBlock"
        },
        {
          "$ref": "#/$defs/drawingBlock"
        },
        {
          "$ref": "#/$defs/signatureBlock"
        },
        {
          "$ref": "#/$defs/diagramBlock"
        },
        {
          "$ref": "#/$defs/canvasBlock"
        }
      ]
    },
    "block": {
      "title": "Block",
      "oneOf": [
        {
          "$ref": "#/$defs/paragraphBlock"
        },
        {
          "$ref": "#/$defs/headingBlock"
        },
        {
          "$ref": "#/$defs/bulletListBlock"
        },
        {
          "$ref": "#/$defs/numberedListBlock"
        },
        {
          "$ref": "#/$defs/checklistBlock"
        },
        {
          "$ref": "#/$defs/quoteBlock"
        },
        {
          "$ref": "#/$defs/codeBlock"
        },
        {
          "$ref": "#/$defs/dividerBlock"
        },
        {
          "$ref": "#/$defs/pageBreakBlock"
        },
        {
          "$ref": "#/$defs/tableBlock"
        },
        {
          "$ref": "#/$defs/imageBlock"
        },
        {
          "$ref": "#/$defs/formulaBlock"
        },
        {
          "$ref": "#/$defs/columnsBlock"
        },
        {
          "$ref": "#/$defs/drawingBlock"
        },
        {
          "$ref": "#/$defs/signatureBlock"
        },
        {
          "$ref": "#/$defs/diagramBlock"
        },
        {
          "$ref": "#/$defs/canvasBlock"
        }
      ]
    },
    "manifestImage": {
      "title": "ManifestImage",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "sha256",
        "type",
        "bytes",
        "width",
        "height",
        "frames"
      ],
      "properties": {
        "sha256": {
          "$ref": "#/$defs/sha256"
        },
        "type": {
          "enum": [
            "png",
            "jpeg",
            "gif",
            "webp"
          ]
        },
        "bytes": {
          "type": "integer",
          "minimum": 1,
          "maximum": 20971520
        },
        "width": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8000
        },
        "height": {
          "type": "integer",
          "minimum": 1,
          "maximum": 8000
        },
        "frames": {
          "type": "integer",
          "minimum": 1,
          "maximum": 1000
        }
      }
    },
    "manifest": {
      "title": "Manifest",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "format",
        "formatVersion",
        "writer",
        "images"
      ],
      "properties": {
        "format": {
          "const": "obelisk"
        },
        "formatVersion": {
          "const": 1
        },
        "writer": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "images": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/manifestImage"
          }
        }
      }
    }
  }
};
