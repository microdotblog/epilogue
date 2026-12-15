import { Edition } from "./Edition";
import { keys } from "../Constants";
import epilogueStorage from "../Storage";
import { isBookISBN, normalizedISBN } from "../ISBN";
import { fetchWithMicroBlogSession } from "../MicroBlogSession";

export class Book {	
	constructor(isbn, title, author, cover_url) {
		this.id = "";
		this.description = "";
		this.work_key = "";
		this.author_id = null;
		
		this.isbn = isbn;
		this.title = title;
		this.author = author;
		this.cover_url = cover_url;
	}
	
	static isISBN(isbn) {
		return isBookISBN(isbn);
	}

	// Use the scanned edition, not a work's first (possibly unrelated) ISBN.
	static async findByISBN(value, signal) {
		const isbn = normalizedISBN(value);
		if (!isBookISBN(isbn)) return null;
		const response = await fetch(`https://openlibrary.org/isbn/${isbn}.json`, { signal });
		if (response.status === 404) return null;
		if (!response.ok) throw new Error("Could not look up this ISBN.");
		const edition = await response.json();
		if (!edition.title) throw new Error("Invalid book response.");
		const authorNames = await Promise.all((edition.authors || []).map(async author => {
			if (!/^\/authors\/OL\d+A$/.test(author.key || "")) return "";
			try {
				const authorResponse = await fetch(`https://openlibrary.org${author.key}.json`, { signal });
				if (!authorResponse.ok) return "";
				return (await authorResponse.json()).name || "";
			} catch (error) {
				if (signal?.aborted) throw error;
				return "";
			}
		}));
		const coverID = (edition.covers || []).find(id => id > 0);
		const cover = coverID ? Book.coverFromOpenLibraryID(coverID) : Book.coverFromOpenLibraryISBN(isbn);
		const book = new Book(isbn, edition.title, authorNames.filter(Boolean).join(", "), cover);
		book.id = edition.key || isbn;
		book.work_key = (edition.works?.[0]?.key || "").replace("/works/", "");
		book.description = typeof edition.description === "string" ? edition.description : edition.description?.value || "";
		book.page_count = edition.number_of_pages;
		return book;
	}

	static downloadOpenLibraryEditions(work_key, handler = function(editions) {}) {
		let url = `https://openlibrary.org/works/${work_key}/editions.json`;
		fetch(url).then(response => response.json()).then(data => {
			var results = [];
			
			for (let entry of data.entries) {
				let title = entry.title;
				var isbn = "";
				if (entry.isbn_13 != undefined) {
					isbn = entry.isbn_13[0];
				}
				else if (entry.isbn_10 != undefined) {
					isbn = entry.isbn_10[0];
				}
				
				var language = "";
				if (entry.languages != undefined) {
					language = Book.languageFromOpenLibrary(entry.languages[0].key);
				}
				
				var cover_id = 0;
				if (entry.covers != undefined) {
					cover_id = entry.covers[0];
				}
				
				var cover_url = "";
				if (cover_id > 0) {
					cover_url = Book.coverFromOpenLibraryID(cover_id);
				}
				else {
					cover_url = Book.coverFromOpenLibraryISBN(isbn);
				}
		
				let e = new Edition();
				e.id = entry.key;
				e.isbn = isbn;
				e.title = title;
				e.cover_url = cover_url;
				e.cover_id = cover_id;
				e.language = language;
				results.push(e);
			}
		
			handler(results);
		}).catch(() => {
			handler([]);
		});
	}

	static searchOpenLibrary(query, handler = function(books) {}) {
		let url = "https://openlibrary.org/search.json?q=" + encodeURIComponent(query);
		fetch(url).then(response => response.json()).then(data => {
			if (!Array.isArray(data.docs)) {
				throw new Error("OpenLibrary search response did not include docs");
			}

			let results = [];
			
			for (let doc of data.docs) {
				let work_key = doc.key.replace("/works/", "");
				let title = doc.title;
				let author = "";
				if (doc.author_name != undefined) {
					author = doc.author_name[0];
				}
				let isbn = "";
				if (doc.isbn != undefined) {
					isbn = doc.isbn[0];
				}
				else if (Book.isISBN(query)) {
					isbn = query;
				}

				let cover_id = 0;
				if (doc.cover_i != undefined) {
					cover_id = doc.cover_i;
				}
								
				let cover_url = "";
				if (cover_id > 0) {
					cover_url = Book.coverFromOpenLibraryID(cover_id);
				}
				else if (isbn.length > 0) {
					cover_url = Book.coverFromOpenLibraryISBN(isbn);
				}

				let b = new Book(isbn, title, author, cover_url);
				b.id = doc.key;
				b.work_key = work_key;
				results.push(b);
			}

			handler(results);
		}).catch(error => {
			console.log("OpenLibrary search error", error);
			handler([]);
		});
	}
	
	static searchGoogleBooks(searchText, handler = function(books) {}) {
		let q = encodeURIComponent(searchText);	
		fetch("https://www.googleapis.com/books/v1/volumes?q=" + q).then(response => response.json()).then(data => {
			var results = [];
			
			if (data.items != undefined) {
				for (let book_item of data.items) {
					var author_name = "";
					var description = "";
					
					if ((book_item.volumeInfo.authors != undefined) && (book_item.volumeInfo.authors.length > 0)) {
						author_name = book_item.volumeInfo.authors[0];
					}
		
					if (book_item.volumeInfo.description != undefined) {
						description = book_item.volumeInfo.description;
					}
		
					var cover_url = "";
					if (book_item.volumeInfo.imageLinks != undefined) {
						cover_url = book_item.volumeInfo.imageLinks.smallThumbnail;
						cover_url = cover_url.replace("http://", "https://");
						cover_url = cover_url.replace("&edge=curl", "");
					}
		
					let isbns = book_item.volumeInfo.industryIdentifiers;
					var best_isbn = "";
					if (isbns != undefined) {
						for (let isbn of isbns) {
							if (isbn.type == "ISBN_13") {
								best_isbn = isbn.identifier;
								break;
							}
							else if (isbn.type == "ISBN_10") {
								best_isbn = isbn.identifier;
							}
						}
					}
		
					if ((best_isbn.length > 0) && (cover_url.length > 0)) {
						let b = new Book(best_isbn, book_item.volumeInfo.title, author_name, cover_url);
						b.id = book_item.id;
						b.description = description;
						b.page_count = book_item.volumeInfo.pageCount;
						results.push(b);
					}
				}
			}
			
			handler(results);
		});		
	}

	static searchMicroBooks(searchText, handler = function(books) {}) {
		let q = encodeURIComponent(searchText);
		epilogueStorage.get(keys.authToken).then(auth_token => {
			var options = {};
			if ((auth_token != null) && (auth_token.length > 0)) {
				options = {
					headers: {
						"Authorization": "Bearer " + auth_token
					}
				};
			}

			fetchWithMicroBlogSession("https://micro.blog/books/search?q=" + q + "&format=jsonfeed", options).then(response => response.json()).then(data => {
				var results = [];
				
				if (data.items != undefined) {
					for (let book_item of data.items) {
						var author_name = "";
						var description = "";
						
						if ((book_item.authors != undefined) && (book_item.authors.length > 0) && (book_item.authors[0].name != undefined)) {
							author_name = book_item.authors[0].name;
						}
						
						if (book_item.content_text != undefined) {
							description = book_item.content_text;
						}
						
						var cover_url = "";
						if (book_item.image != undefined) {
							cover_url = book_item.image.replace("http://", "https://");
						}
						
						var best_isbn = "";
						const metadata = book_item._microblog || {};
						if (metadata.isbn != undefined) {
							best_isbn = metadata.isbn;
						}
			
						if ((best_isbn.length > 0) && (cover_url.length > 0)) {
							let b = new Book(best_isbn, book_item.title, author_name, cover_url);
							b.id = (book_item.id != undefined) ? book_item.id : best_isbn;
							b.description = description;
							b.page_count = metadata.page_count ?? book_item.page_count;
							b.background_color = metadata.background_color;
							b.background_url = metadata.background_url;
							b.author_id = metadata.author_id;
							results.push(b);
						}
					}
				}
				
				handler(results);
			}).catch(() => {
				handler([]);
			});
		}).catch(() => {
			handler([]);
		});
	}
	
	static languageFromOpenLibrary(key) {
		let languages = require("../../config/languages.json");
		return languages[key];
	}

	static coverFromOpenLibraryISBN(isbn) {
		let size = "M";
		let cover_url = "https://covers.openlibrary.org/b/isbn/" + isbn + "-" + size + ".jpg";		
		return cover_url;
	}
	
	static coverFromOpenLibraryID(cover_id) {
		let size = "M";
		let cover_url = "https://covers.openlibrary.org/b/id/" + cover_id + "-" + size + ".jpg";		
		return cover_url;
	}
}
