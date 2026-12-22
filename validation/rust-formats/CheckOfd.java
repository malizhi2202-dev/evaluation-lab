import org.ofdrw.reader.*;
public class CheckOfd {
    public static void main(String[] args) throws Exception {
        try (var reader = new OFDReader(args[0])) {
            if (args.length>1 && args[1].equals("image")) {
                if(reader.getNumberOfPages()!=1 || reader.getPage(1)==null) throw new AssertionError("page");
                System.out.println("PASS image page"); return;
            }
            if (reader.getNumberOfPages() != 2) throw new AssertionError("pages");
            var extractor = new ContentExtractor(reader);
            String[][] expected = {{"FP20260042","11300.00"},{"FP20260043","890.75"}};
            for (int i=0; i<2; i++) {
                String text = String.join("",extractor.getPageContent(i+1));
                System.out.println(text);
                for (String field: expected[i])
                    if (!text.contains(field)) throw new AssertionError(field);
                if (!text.contains("发票编号") || !text.contains("价税合计"))
                    throw new AssertionError("labels");
                if (args.length > 1) for (var obj : extractor.getPageTextObject(i+1)) {
                    System.out.println("font=" + obj.getFont());
                    System.out.println("id=" + obj.getID());
                }
            }
        }
    }
}
